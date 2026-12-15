// Preserve the original greeting. Updated DSH clients reply with a tiny,
// strictly typed status packet. The first packet after a pause is a baseline.
use std::{
    env,
    fs::File,
    io::{Read, Write},
    os::windows::io::{AsRawHandle, FromRawHandle},
    ptr,
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{ERROR_PIPE_CONNECTED, INVALID_HANDLE_VALUE},
    Storage::FileSystem::PIPE_ACCESS_DUPLEX,
    System::Pipes::{
        ConnectNamedPipe, CreateNamedPipeW, PeekNamedPipe, PIPE_REJECT_REMOTE_CLIENTS,
        PIPE_UNLIMITED_INSTANCES,
    },
};

#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Snapshot {
    title: Option<String>,
    today: Option<f64>,
    balance: Option<f64>,
    currency: Option<String>,
    signed_out: Option<bool>,
    stale: Option<bool>,
    period: Option<String>,
    percent: Option<u8>,
    running: bool,
    tokens: u64,
    ok: u64,
    fail: u64,
    errors: u64,
    compact: u64,
    end: u64,
    interrupted: bool,
}

#[derive(Default, Clone)]
pub struct Feed(Arc<Mutex<Option<(Instant, Snapshot)>>>);

impl Feed {
    pub fn latest(&self) -> Option<Snapshot> {
        // Background DSH windows poll every five seconds.
        self.0
            .lock()
            .ok()?
            .as_ref()
            .filter(|(at, _)| at.elapsed() < Duration::from_secs(12))
            .map(|(_, s)| s.clone())
    }
}

fn read_status(pipe: &mut File) -> Option<Snapshot> {
    let start = Instant::now();
    let mut buf = [0u8; 2048];
    let mut len = 0;
    while start.elapsed() < Duration::from_millis(220) && len < buf.len() {
        let mut count = 0;
        // SAFETY: the file remains open and count points to a writable DWORD.
        if unsafe {
            PeekNamedPipe(
                pipe.as_raw_handle(),
                ptr::null_mut(),
                0,
                ptr::null_mut(),
                &mut count,
                ptr::null_mut(),
            )
        } == 0
        {
            return None;
        }
        if count == 0 {
            thread::sleep(Duration::from_millis(4));
            continue;
        }
        let limit = (len + count as usize).min(buf.len());
        let n = pipe.read(&mut buf[len..limit]).ok()?;
        if n == 0 {
            return None;
        }
        len += n;
        if buf[len - 1] == b'\n' {
            let data: Snapshot = serde_json::from_slice(&buf[..len]).ok()?;
            return (data.percent.unwrap_or(0) <= 100).then_some(data);
        }
    }
    None
}

pub fn serve(feed: Feed) {
    let user = env::var("USERNAME").unwrap_or_default();
    listen(feed, user);
}

fn listen(feed: Feed, user: String) {
    let name: Vec<u16> = format!(r"\\.\pipe\dsh-fam-pet-v1-{user}")
        .encode_utf16()
        .chain([0])
        .collect();
    loop {
        // SAFETY: name is NUL terminated. No overlapped I/O or custom ACL.
        let handle = unsafe {
            CreateNamedPipeW(
                name.as_ptr(),
                PIPE_ACCESS_DUPLEX,
                PIPE_REJECT_REMOTE_CLIENTS,
                PIPE_UNLIMITED_INSTANCES,
                2048,
                2048,
                0,
                ptr::null(),
            )
        };
        if handle == INVALID_HANDLE_VALUE {
            eprintln!(
                "Desktop presence unavailable: {}",
                std::io::Error::last_os_error()
            );
            return;
        }
        // SAFETY: the file owns this valid handle until the end of this iteration.
        let mut pipe = unsafe { File::from_raw_handle(handle) };
        if unsafe { ConnectNamedPipe(handle, ptr::null_mut()) } == 0
            && std::io::Error::last_os_error().raw_os_error() != Some(ERROR_PIPE_CONNECTED as i32)
        {
            continue;
        }
        if pipe.write_all(b"fam-pet/1\n").is_ok() {
            if let Some(status) = read_status(&mut pipe) {
                *feed.0.lock().unwrap() = Some((Instant::now(), status));
            }
        }
    }
}

#[test]
fn dsh_plugin_round_trip_on_isolated_pipe() {
    let feed = Feed::default();
    let server = feed.clone();
    let user = format!("test-{}", std::process::id());
    let key = user.clone();
    thread::spawn(move || listen(server, key));
    let result = std::process::Command::new("node")
        .env("USERNAME", user)
        .args([
            "--input-type=module",
            "-e",
            r#"
            import {desktopActive, createDesktopBridge} from '../lib/desktop.js'
            const runtime = {
              workMode:'thinking', tools:{ok:2,fail:0}, errors:{count:0},
              spend:{tokensToday:999,today:4.66}, compaction:{seq:3}, turnEndSeq:1,
              balance:{ok:true,total:64.12,currency:'CNY'},period:'valley',
            }
            let time = 0
            const bridge = createDesktopBridge({runtime, rollDay() {}},
              data => time ? desktopActive(data) : false, () => time)
            await bridge.fromPage('67', encodeURIComponent('本地会话'))
            time = 8000
            if (!await bridge.tick()) process.exitCode = 1
        "#,
        ])
        .status()
        .unwrap();
    assert!(result.success());
    for _ in 0..50 {
        if let Some(s) = feed.latest() {
            assert_eq!(s.percent, Some(67));
            assert!(s.running);
            assert_eq!(s.compact, 3);
            assert_eq!(s.title.as_deref(), Some("本地会话"));
            assert_eq!(s.balance, Some(64.12));
            assert_eq!(s.today, Some(4.66));
            assert_eq!(s.period.as_deref(), Some("valley"));
            return;
        }
        thread::sleep(Duration::from_millis(10));
    }
    panic!("no DSH status arrived");
}
