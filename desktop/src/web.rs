// Local endpoint for the Chrome extension that follows claude.ai.
//
// Listens on 127.0.0.1 only. POSTs are accepted only with a chrome-extension://
// Origin, which web pages cannot forge, so a site open in the browser cannot
// drive the pet. Bodies are small JSON status reports: whether a reply is
// streaming, the tab title, and the account usage numbers. No message text.
use crate::claude::{parse_usage, Limits};
use serde::{Deserialize, Serialize};
#[cfg(test)]
mod tests;
use std::{
    collections::HashMap,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub const PORT: u16 = 48217;
const MAX_REQUEST: usize = 64 * 1024;
// The content script sends a heartbeat every 5 s; a silent tab is gone.
const TAB_TIMEOUT: Duration = Duration::from_secs(15);

static LAST_SEEN: AtomicU64 = AtomicU64::new(0);

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

// A claude.ai tab reported in recently. Counts as "Claude is open".
pub fn active() -> bool {
    now_secs().saturating_sub(LAST_SEEN.load(Ordering::Relaxed)) < TAB_TIMEOUT.as_secs()
}

#[derive(Deserialize)]
struct Message {
    #[serde(rename = "type")]
    kind: String,
    tab: i64,
    title: Option<String>,
    #[serde(default)]
    streaming: bool,
    #[serde(default)]
    visible: bool,
    event: Option<String>,
    usage: Option<serde_json::Value>,
}

struct Tab {
    title: Option<String>,
    streaming: bool,
    visible: bool,
    seen: Instant,
    touched: Instant,
    // Wall-clock twin of `touched`, sent so the frontend can compare it with
    // a Claude Code session's last record.
    touched_at: SystemTime,
}

#[derive(Default)]
struct Inner {
    tabs: HashMap<i64, Tab>,
    action: Option<&'static str>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub title: Option<String>,
    pub used: Option<u64>,
    pub capacity: Option<u64>,
    pub running: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub action: Option<&'static str>,
    // Last reply start/end or streaming report, unix milliseconds.
    pub active_at: Option<u64>,
}

fn unix_ms(t: SystemTime) -> Option<u64> {
    t.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64)
}

fn rank(action: Option<&'static str>) -> u8 {
    match action {
        Some("interrupt" | "cheer") => 3,
        Some("drink") => 1,
        _ => 0,
    }
}

#[derive(Default, Clone)]
pub struct Web(Arc<Mutex<Inner>>);
impl Web {
    fn apply(&self, message: Message, limits: &Limits, now: Instant) {
        let Ok(mut inner) = self.0.lock() else { return };
        if message.kind == "closed" {
            inner.tabs.remove(&message.tab);
            return;
        }
        if message.kind != "state" {
            return;
        }
        LAST_SEEN.store(now_secs(), Ordering::Relaxed);
        let title = message
            .title
            .map(|t| t.trim().chars().take(120).collect::<String>())
            .filter(|t| !t.is_empty());
        let event = match message.event.as_deref() {
            Some("start") => Some("drink"),
            Some("end") => Some("cheer"),
            Some("interrupt") => Some("interrupt"),
            _ => None,
        };
        let tab = inner.tabs.entry(message.tab).or_insert(Tab {
            title: None,
            streaming: false,
            visible: false,
            seen: now,
            touched: now,
            touched_at: SystemTime::now(),
        });
        tab.title = title;
        tab.streaming = message.streaming;
        tab.visible = message.visible;
        tab.seen = now;
        if event.is_some() || message.streaming {
            tab.touched = now;
            tab.touched_at = SystemTime::now();
        }
        if let Some(action) = event {
            if rank(Some(action)) >= rank(inner.action) {
                inner.action = Some(action);
            }
        }
        drop(inner);
        if let Some(state) = message
            .usage
            .and_then(|u| serde_json::to_vec(&u).ok())
            .and_then(|b| parse_usage(&b))
        {
            limits.record_web(state);
        }
    }

    // The tab that is writing wins, then the one in front, then the latest.
    pub fn snapshot(&self, now: Instant) -> Option<Snapshot> {
        let mut inner = self.0.lock().ok()?;
        inner
            .tabs
            .retain(|_, t| now.saturating_duration_since(t.seen) < TAB_TIMEOUT);
        let tab = inner
            .tabs
            .values()
            .max_by_key(|t| (t.streaming, t.visible, t.touched))?;
        let snapshot = Snapshot {
            title: tab.title.clone(),
            used: None,
            capacity: None,
            running: inner.tabs.values().any(|t| t.streaming),
            action: None,
            active_at: unix_ms(tab.touched_at),
        };
        Some(Snapshot {
            action: inner.action.take(),
            ..snapshot
        })
    }
}

#[derive(Debug, PartialEq)]
struct Request<'a> {
    method: &'a str,
    path: &'a str,
    origin: Option<&'a str>,
    body: &'a [u8],
}

#[derive(Debug, PartialEq)]
enum Parse<'a> {
    Done(Request<'a>),
    More,
    Bad,
}

fn parse(buf: &[u8]) -> Parse<'_> {
    let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") else {
        return if buf.len() > 8192 { Parse::Bad } else { Parse::More };
    };
    let Ok(head) = std::str::from_utf8(&buf[..end]) else {
        return Parse::Bad;
    };
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or_default().split(' ');
    let (Some(method), Some(path)) = (first.next(), first.next()) else {
        return Parse::Bad;
    };
    let mut origin = None;
    let mut length = 0usize;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let value = value.trim();
        if name.eq_ignore_ascii_case("origin") {
            origin = Some(value);
        } else if name.eq_ignore_ascii_case("content-length") {
            match value.parse() {
                Ok(n) if n <= MAX_REQUEST => length = n,
                _ => return Parse::Bad,
            }
        }
    }
    let body = &buf[end + 4..];
    if body.len() < length {
        return Parse::More;
    }
    Parse::Done(Request {
        method,
        path,
        origin,
        body: &body[..length],
    })
}

const CORS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: content-type\r\nAccess-Control-Allow-Private-Network: true\r\n";

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\n{CORS}Content-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

fn handle(mut stream: TcpStream, web: &Web, limits: &Limits) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    loop {
        match parse(&buf) {
            Parse::More => {}
            Parse::Bad => return respond(&mut stream, "400 Bad Request", ""),
            Parse::Done(request) => {
                let extension = request
                    .origin
                    .is_some_and(|o| o.starts_with("chrome-extension://"));
                return match (request.method, request.path) {
                    ("OPTIONS", _) => respond(&mut stream, "204 No Content", ""),
                    ("GET", "/v1/ping") => respond(&mut stream, "200 OK", "ok"),
                    ("POST", "/v1/claude-web") if extension => {
                        match serde_json::from_slice::<Message>(request.body) {
                            Ok(message) => {
                                web.apply(message, limits, Instant::now());
                                respond(&mut stream, "204 No Content", "")
                            }
                            Err(_) => respond(&mut stream, "400 Bad Request", ""),
                        }
                    }
                    ("POST", "/v1/claude-web") => respond(&mut stream, "403 Forbidden", ""),
                    _ => respond(&mut stream, "404 Not Found", ""),
                };
            }
        }
        if buf.len() > MAX_REQUEST + 8192 {
            return respond(&mut stream, "413 Payload Too Large", "");
        }
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => return,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
    }
}

pub fn serve(web: Web, limits: Limits) {
    // Another copy already owns the port; the single-instance guard makes this rare.
    let Ok(listener) = TcpListener::bind(("127.0.0.1", PORT)) else {
        return;
    };
    for stream in listener.incoming().flatten() {
        // Requests are tiny and sequential (one browser); no thread per client.
        handle(stream, &web, &limits);
    }
}
