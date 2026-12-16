// Follow Claude Code sessions (CLI or the Code tab of Claude Desktop) from their
// local JSONL transcripts, and read the account-wide 5-hour / weekly limits.
//
// Transcripts: %CLAUDE_CONFIG_DIR% or %USERPROFILE%\.claude\projects\<project>\<session>.jsonl
// Only event kinds, timestamps, token usage, model ids and titles are kept.
// Message bodies, tool inputs and tool outputs are never stored or forwarded.
use serde::{Deserialize, Serialize};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
#[cfg(test)]
mod tests;
use std::{
    collections::HashMap,
    env,
    sync::atomic::{AtomicU64, Ordering},
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex},
    time::{Duration, Instant, SystemTime},
};

// ---------------------------------------------------------------- transcript

#[derive(Deserialize)]
struct Record {
    #[serde(rename = "type")]
    kind: Option<String>,
    subtype: Option<String>,
    timestamp: Option<String>,
    #[serde(rename = "isSidechain", default)]
    sidechain: bool,
    #[serde(rename = "isMeta", default)]
    meta: bool,
    #[serde(rename = "isCompactSummary", default)]
    compact_summary: bool,
    cwd: Option<String>,
    summary: Option<String>,
    #[serde(rename = "customTitle")]
    custom_title: Option<String>,
    #[serde(rename = "aiTitle")]
    ai_title: Option<String>,
    message: Option<Message>,
}
#[derive(Deserialize)]
struct Message {
    id: Option<String>,
    model: Option<String>,
    stop_reason: Option<String>,
    usage: Option<Usage>,
    content: Option<Content>,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Blocks(Vec<Block>),
    Other(serde::de::IgnoredAny),
}
// Tool inputs/outputs and thinking are skipped by serde (unknown fields).
#[derive(Deserialize)]
struct Block {
    #[serde(rename = "type")]
    kind: Option<String>,
    is_error: Option<bool>,
    text: Option<String>,
}
#[derive(Deserialize)]
struct Usage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: u64,
    #[serde(default)]
    cache_read_input_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
}

#[derive(Deserialize, Serialize, Debug, Clone, PartialEq)]
pub struct UsageWindow {
    window_minutes: u32,
    pub(crate) used_percent: f64,
    resets_at: Option<i64>,
}

const DEFAULT_CONTEXT: u64 = 200_000;
const LARGE_CONTEXT: u64 = 1_000_000;

// Window chosen in the panel; 0 means automatic.
static PANEL_CONTEXT: AtomicU64 = AtomicU64::new(0);

// Out-of-range or missing values fall back to automatic (0).
fn panel_value(tokens: Option<u64>) -> u64 {
    tokens.filter(|t| (1_000..=10_000_000).contains(t)).unwrap_or(0)
}

pub fn set_context(tokens: Option<u64>) {
    PANEL_CONTEXT.store(panel_value(tokens), Ordering::Relaxed);
}

// Model ids carry no window size except an explicit tag such as
// "claude-sonnet-4-5[1m]" or "...[400k]". Anything else is not trusted.
fn model_window(model: &str) -> Option<u64> {
    let tag = model.rsplit_once('[')?.1.strip_suffix(']')?.to_ascii_lowercase();
    let (digits, scale) = match tag.as_bytes().last()? {
        b'k' => (&tag[..tag.len() - 1], 1_000),
        b'm' => (&tag[..tag.len() - 1], 1_000_000),
        _ => return None,
    };
    let value = digits.parse::<u64>().ok()?.checked_mul(scale)?;
    (1_000..=10_000_000).contains(&value).then_some(value)
}

// Priority: panel setting > FAM_CLAUDE_CONTEXT > a size tag in the model id >
// the old guess (200K, or 1M once a single request exceeds 200K).
fn resolve_context(panel: u64, env: Option<u64>, model: Option<&str>, used: u64) -> u64 {
    if panel > 0 {
        return panel;
    }
    if let Some(v) = env.filter(|v| *v > 0) {
        return v;
    }
    if let Some(v) = model.and_then(model_window) {
        return v.max(used);
    }
    if used > DEFAULT_CONTEXT {
        LARGE_CONTEXT
    } else {
        DEFAULT_CONTEXT
    }
}

fn context_window(model: Option<&str>, used: u64) -> u64 {
    let env = env::var("FAM_CLAUDE_CONTEXT")
        .ok()
        .and_then(|v| v.trim().parse::<u64>().ok());
    resolve_context(PANEL_CONTEXT.load(Ordering::Relaxed), env, model, used)
}

fn rank(action: Option<&'static str>) -> u8 {
    match action {
        Some("compaction") => 4,
        Some("interrupt" | "cheer") => 3,
        Some("puke") => 2,
        Some("drink") => 1,
        _ => 0,
    }
}

#[derive(Default, Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    title: Option<String>,
    used: Option<u64>,
    capacity: Option<u64>,
    running: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    action: Option<&'static str>,
    #[serde(skip)]
    active_at: Option<SystemTime>,
    // `active_at` for the frontend, unix milliseconds, set on each poll.
    #[serde(rename = "activeAt")]
    active_ms: Option<u64>,
    #[serde(skip)]
    named: Option<String>,
    #[serde(skip)]
    folder: Option<String>,
    #[serde(skip)]
    message_id: Option<String>,
    #[serde(skip)]
    model: Option<String>,
    // The last assistant record had text only and no explicit stop reason.
    #[serde(skip)]
    settling: bool,
}

fn short(text: &str) -> Option<String> {
    let text = text.trim();
    (!text.is_empty()).then(|| text.chars().take(120).collect())
}

impl Snapshot {
    fn act(&mut self, action: &'static str) {
        if rank(Some(action)) >= rank(self.action) {
            self.action = Some(action);
        }
    }
    fn finish(&mut self, action: &'static str) {
        self.running = false;
        self.settling = false;
        self.act(action);
    }
    fn apply(&mut self, line: &[u8]) {
        let Ok(record) = serde_json::from_slice::<Record>(line) else {
            return;
        };
        if let Some(stamp) = record
            .timestamp
            .as_deref()
            .and_then(|v| OffsetDateTime::parse(v, &Rfc3339).ok())
        {
            self.active_at = Some(stamp.into());
        }
        if let Some(cwd) = record.cwd.as_deref() {
            self.folder = cwd
                .rsplit(['\\', '/'])
                .find(|s| !s.is_empty())
                .and_then(short);
        }
        // Subagent records only prove activity. The main session drives the pet.
        if record.sidechain {
            return;
        }
        match record.kind.as_deref() {
            Some("custom-title") => {
                if let Some(t) = record.custom_title.as_deref().and_then(short) {
                    self.named = Some(t);
                }
            }
            Some("summary" | "ai-title") => {
                let text = record.summary.as_deref().or(record.ai_title.as_deref());
                if let Some(t) = text.and_then(short) {
                    self.title = Some(t);
                }
            }
            Some("system") if record.subtype.as_deref() == Some("compact_boundary") => {
                self.used = None;
                self.act("compaction");
            }
            Some("user") => self.user(record),
            Some("assistant") => self.assistant(record),
            _ => {}
        }
    }
    fn user(&mut self, record: Record) {
        if record.meta || record.compact_summary {
            return;
        }
        let Some(content) = record.message.and_then(|m| m.content) else {
            return;
        };
        let mut texts = Vec::new();
        let mut tool_result = false;
        let mut failed = false;
        match &content {
            Content::Text(text) => texts.push(text.as_str()),
            Content::Blocks(blocks) => {
                for block in blocks {
                    match block.kind.as_deref() {
                        Some("tool_result") => {
                            tool_result = true;
                            failed |= block.is_error == Some(true);
                        }
                        Some("text") => texts.extend(block.text.as_deref()),
                        _ => {}
                    }
                }
            }
            Content::Other(_) => return,
        }
        if texts
            .iter()
            .any(|t| t.trim_start().starts_with("[Request interrupted by user"))
        {
            self.finish("interrupt");
            return;
        }
        if tool_result {
            self.running = true;
            self.settling = false;
            if failed {
                self.act("puke");
            }
            return;
        }
        // Local slash commands (/model, /cost…) are echoed as tagged user records.
        if texts.iter().all(|t| {
            let t = t.trim_start();
            t.is_empty() || t.starts_with("<command-") || t.starts_with("<local-command")
        }) {
            return;
        }
        self.running = true;
        self.settling = false;
    }
    fn assistant(&mut self, record: Record) {
        let Some(message) = record.message else { return };
        // API error placeholders carry no real usage.
        if message.model.as_deref() == Some("<synthetic>") {
            return;
        }
        if let Some(usage) = &message.usage {
            let used = usage.input_tokens
                + usage.cache_creation_input_tokens
                + usage.cache_read_input_tokens
                + usage.output_tokens;
            if used > 0 {
                self.used = Some(used);
                self.model.clone_from(&message.model);
                self.capacity = Some(context_window(message.model.as_deref(), used));
            }
        }
        // One API response is written as several records sharing an id.
        if message.id.is_some() && message.id != self.message_id {
            self.message_id.clone_from(&message.id);
            if self.message_id.is_some() {
                self.act("drink");
            }
        }
        self.running = true;
        match message.stop_reason.as_deref() {
            Some("end_turn" | "stop_sequence" | "refusal") => self.finish("cheer"),
            Some(_) => self.settling = false,
            None => {
                let tool = matches!(&message.content, Some(Content::Blocks(b))
                    if b.iter().any(|b| b.kind.as_deref() == Some("tool_use")));
                let text = matches!(&message.content, Some(Content::Blocks(b))
                    if b.iter().any(|b| b.kind.as_deref() == Some("text")));
                self.settling = text && !tool;
            }
        }
    }
    fn label(&self) -> Option<String> {
        self.named
            .clone()
            .or_else(|| self.title.clone())
            .or_else(|| self.folder.clone())
    }
}

// Titles are usually written near the start of a transcript, outside the tail.
fn head_titles(path: &Path, snapshot: &mut Snapshot) {
    let Ok(file) = File::open(path) else { return };
    let mut data = Vec::new();
    if file.take(HEAD_READ).read_to_end(&mut data).is_err() {
        return;
    }
    for line in data.split(|b| *b == b'\n') {
        let wanted = [&b"\"summary\""[..], b"\"custom-title\"", b"\"ai-title\"", b"\"cwd\""];
        if !wanted
            .iter()
            .any(|w| line.windows(w.len()).any(|s| s == *w))
        {
            continue;
        }
        let Ok(record) = serde_json::from_slice::<Record>(line) else {
            continue;
        };
        if let Some(cwd) = record.cwd.as_deref() {
            if snapshot.folder.is_none() {
                snapshot.folder = cwd
                    .rsplit(['\\', '/'])
                    .find(|s| !s.is_empty())
                    .and_then(short);
            }
        }
        match record.kind.as_deref() {
            Some("custom-title") => {
                if let Some(t) = record.custom_title.as_deref().and_then(short) {
                    snapshot.named = Some(t);
                }
            }
            Some("summary" | "ai-title") => {
                let text = record.summary.as_deref().or(record.ai_title.as_deref());
                if let Some(t) = text.and_then(short) {
                    snapshot.title = Some(t);
                }
            }
            _ => {}
        }
    }
}

const HEAD_READ: u64 = 512 * 1024;
const MAX_READ: u64 = 2 * 1024 * 1024;
// Claude Code writes the reply text before an explicit stop. Treat a quiet
// transcript after a text-only answer as the end of the turn.
const SETTLE: Duration = Duration::from_secs(4);

#[derive(Default)]
struct Tail {
    offset: u64,
    snapshot: Snapshot,
    skip_partial: bool,
    grew: Option<Instant>,
}

impl Tail {
    fn update(&mut self, file: &mut File, len: u64) -> io::Result<()> {
        let reset = self.offset == 0 || len < self.offset || len - self.offset > MAX_READ;
        if reset {
            let keep = (
                self.snapshot.named.take(),
                self.snapshot.title.take(),
                self.snapshot.folder.take(),
            );
            *self = Self::default();
            (self.snapshot.named, self.snapshot.title, self.snapshot.folder) = keep;
            self.offset = len.saturating_sub(MAX_READ);
            self.skip_partial = self.offset > 0;
        }
        self.snapshot.action = None;
        if len == self.offset {
            if self.snapshot.running
                && self.snapshot.settling
                && self.grew.is_some_and(|t| t.elapsed() >= SETTLE)
            {
                self.snapshot.finish("cheer");
            }
            return Ok(());
        }
        file.seek(SeekFrom::Start(self.offset))?;
        let mut buf = Vec::new();
        file.take(len - self.offset).read_to_end(&mut buf)?;
        for line in buf.split_inclusive(|b| *b == b'\n') {
            if !line.ends_with(b"\n") {
                break;
            }
            self.offset += line.len() as u64;
            if !self.skip_partial {
                self.snapshot.apply(line);
            }
            self.skip_partial = false;
        }
        self.grew = Some(Instant::now());
        // Never replay actions from history on startup, switching or truncation.
        if reset {
            self.snapshot.action = None;
            // A history that ends in a reply is not a turn in progress.
            if self.snapshot.settling {
                self.snapshot.running = false;
                self.snapshot.settling = false;
            }
        }
        Ok(())
    }
}

// Claude Code appends and closes its transcript, so a write lock cannot show
// liveness. Rank by observed growth like the Codex monitor.
type Activity = HashMap<PathBuf, (u64, SystemTime)>;
fn latest(
    projects: &Path,
    pinned: Option<&str>,
    activity: &mut Activity,
    now: SystemTime,
) -> Option<(SystemTime, PathBuf)> {
    fs::read_dir(projects)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| !e.file_name().to_str().is_some_and(crate::relogin::is_relogin_project))
        .filter_map(|project| fs::read_dir(project.path()).ok())
        .flat_map(|dir| dir.flatten())
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let stem = name.strip_suffix(".jsonl")?;
            // Older versions stored subagents beside the main transcript.
            if stem.starts_with("agent-") || pinned.is_some_and(|p| p != stem) {
                return None;
            }
            if !entry.file_type().ok()?.is_file() {
                return None;
            }
            let path = entry.path();
            let meta = fs::metadata(&path).ok()?;
            let modified = meta.modified().ok()?;
            let seen = match activity.get(&path) {
                Some((size, _)) if *size != meta.len() => now,
                Some((_, prev)) => modified.max(*prev),
                None => modified,
            };
            activity.insert(path.clone(), (meta.len(), seen));
            Some((seen, path))
        })
        .max()
}

#[cfg(windows)]
pub fn claude_process() -> bool {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, INVALID_HANDLE_VALUE},
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        },
    };
    // SAFETY: the snapshot handle is closed below; entry.dwSize is initialised.
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE || snap.is_null() {
            return false;
        }
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut found = false;
        let mut ok = Process32FirstW(snap, &mut entry) != 0;
        while ok {
            let end = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(260);
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
            if name.eq_ignore_ascii_case("claude.exe") {
                found = true;
                break;
            }
            ok = Process32NextW(snap, &mut entry) != 0;
        }
        CloseHandle(snap);
        found
    }
}
#[cfg(not(windows))]
pub fn claude_process() -> bool {
    false
}

// ---------------------------------------------------------------- presence
//
// "A Claude interface is open" means one of: a visible window of claude.exe
// (Claude Desktop; minimized counts, hidden-to-tray does not), a Claude Code
// transcript written in the last few seconds (the CLI lives in a terminal
// window, not its own), or a claude.ai tab reported by the extension.

fn exe_is_claude(path: &str) -> bool {
    path.rsplit(['\\', '/'])
        .next()
        .is_some_and(|name| name.eq_ignore_ascii_case("claude.exe"))
}

// IsWindowVisible stays true for minimized windows; cloaked covers windows on
// other virtual desktops' shells and UWP-style hidden frames.
fn is_claude_window(visible: bool, cloaked: bool, title_len: i32, exe: Option<&str>) -> bool {
    visible && !cloaked && title_len > 0 && exe.is_some_and(exe_is_claude)
}

#[cfg(windows)]
fn process_path(pid: u32) -> Option<String> {
    use windows_sys::Win32::{
        Foundation::CloseHandle,
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    };
    // SAFETY: the handle is closed before returning; size is the buffer length.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = [0u16; 1024];
        let mut size = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        (ok != 0).then(|| String::from_utf16_lossy(&buf[..size as usize]))
    }
}

#[cfg(windows)]
pub fn claude_window_visible() -> bool {
    use std::ffi::c_void;
    use windows_sys::Win32::{
        Foundation::{HWND, LPARAM},
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
        UI::WindowsAndMessaging::{
            EnumWindows, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible,
        },
    };
    struct Search {
        found: bool,
        // pid → is claude.exe, so each process is opened once per scan.
        seen: HashMap<u32, bool>,
    }
    unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> i32 {
        // SAFETY: `data` is the &mut Search passed to EnumWindows below.
        let search = &mut *(data as *mut Search);
        let visible = IsWindowVisible(hwnd) != 0;
        if !visible {
            return 1;
        }
        let mut cloaked = 0u32;
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            &mut cloaked as *mut u32 as *mut c_void,
            4,
        );
        let cloaked = hr == 0 && cloaked != 0;
        let title_len = GetWindowTextLengthW(hwnd);
        if cloaked || title_len <= 0 {
            return 1;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        let claude = *search
            .seen
            .entry(pid)
            .or_insert_with(|| process_path(pid).is_some_and(|p| exe_is_claude(&p)));
        if claude && is_claude_window(visible, cloaked, title_len, Some("claude.exe")) {
            search.found = true;
            return 0;
        }
        1
    }
    let mut search = Search {
        found: false,
        seen: HashMap::new(),
    };
    // SAFETY: the callback only runs during this call, while `search` lives.
    unsafe {
        EnumWindows(Some(visit), &mut search as *mut Search as LPARAM);
    }
    search.found
}
#[cfg(not(windows))]
pub fn claude_window_visible() -> bool {
    false
}

pub const CLI_RECENT: Duration = Duration::from_secs(10);

fn any_recent(times: impl IntoIterator<Item = SystemTime>, now: SystemTime, window: Duration) -> bool {
    times
        .into_iter()
        .any(|t| now.duration_since(t).map_or(true, |age| age <= window))
}

// Main-session transcripts only, by modification time. Cheap enough every 2 s.
pub fn cli_recent(now: SystemTime) -> bool {
    if crate::relogin::cli_quiet() {
        return false;
    }
    let Some(projects) = home().map(|h| h.join("projects")) else {
        return false;
    };
    let Ok(dirs) = fs::read_dir(projects) else {
        return false;
    };
    let times = dirs
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| !e.file_name().to_str().is_some_and(crate::relogin::is_relogin_project))
        .filter_map(|project| fs::read_dir(project.path()).ok())
        .flat_map(|dir| dir.flatten())
        .filter(|e| {
            e.file_name()
                .to_str()
                .is_some_and(|n| n.ends_with(".jsonl") && !n.starts_with("agent-"))
        })
        .filter_map(|e| e.metadata().ok()?.modified().ok());
    any_recent(times, now, CLI_RECENT)
}

pub fn home() -> Option<PathBuf> {
    env::var_os("CLAUDE_CONFIG_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("USERPROFILE")
                .or_else(|| env::var_os("HOME"))
                .map(|p| PathBuf::from(p).join(".claude"))
        })
}

// A transcript counts as online while it grew recently, or while Claude is open.
const ONLINE: Duration = Duration::from_secs(30 * 60);
const IDLE: Duration = Duration::from_secs(10 * 60);

pub struct Monitor {
    activity: Activity,
    projects: Option<PathBuf>,
    pinned: Option<String>,
    path: Option<PathBuf>,
    scanned: Option<Instant>,
    process: bool,
    tail: Tail,
}
impl Monitor {
    pub fn new() -> Self {
        Self {
            activity: Activity::new(),
            projects: home().map(|p| p.join("projects")),
            pinned: env::var("FAM_CLAUDE_SESSION")
                .ok()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty()),
            path: None,
            scanned: None,
            process: false,
            tail: Tail::default(),
        }
    }
    pub fn poll(&mut self) -> Option<Snapshot> {
        if self
            .scanned
            .is_none_or(|t| t.elapsed() >= Duration::from_secs(5))
        {
            self.scanned = Some(Instant::now());
            // A visible Claude window, not just a process: Claude Desktop keeps
            // claude.exe running in the background after its window closes.
            self.process = claude_window_visible();
            let now = SystemTime::now();
            let found = latest(
                self.projects.as_ref()?,
                self.pinned.as_deref(),
                &mut self.activity,
                now,
            );
            let path = found
                .filter(|(seen, _)| {
                    self.process || now.duration_since(*seen).unwrap_or_default() < ONLINE
                })
                .map(|pair| pair.1);
            if self.path != path {
                self.path = path;
                self.tail = Tail::default();
                if let Some(p) = &self.path {
                    head_titles(p, &mut self.tail.snapshot);
                }
            }
        }
        let mut file = File::open(self.path.as_ref()?).ok()?;
        let metadata = file.metadata().ok()?;
        self.tail.update(&mut file, metadata.len()).ok()?;
        let mut result = self.tail.snapshot.clone();
        result.title = result.label();
        // Recomputed every poll so a panel change applies without a new reply.
        result.capacity = result
            .used
            .map(|used| context_window(result.model.as_deref(), used));
        let active_at = result.active_at.or_else(|| metadata.modified().ok())?;
        result.active_ms = active_at
            .duration_since(SystemTime::UNIX_EPOCH)
            .ok()
            .map(|d| d.as_millis() as u64);
        if active_at.elapsed().unwrap_or_default() > IDLE {
            result.running = false;
        }
        Some(result)
    }
}

// ---------------------------------------------------------------- limits
//
// The 5-hour and weekly limits are shared by Claude chat, Desktop and Claude
// Code. Claude Code keeps an OAuth token in .credentials.json; the same endpoint
// backs its /usage screen. The token is read-only here: never refreshed,
// written, logged, or handed to the WebView, and only sent to api.anthropic.com.

#[derive(Default, Clone, Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LimitState {
    pub(crate) five_hour: Option<UsageWindow>,
    week: Option<UsageWindow>,
    #[serde(skip_serializing_if = "Option::is_none")]
    note: Option<&'static str>,
    // Chat leaves no local transcript. A rising quota is the only sign of it:
    // `activity` counts observed rises, `active_at` is the last one (unix secs).
    pub(crate) activity: u64,
    active_at: Option<i64>,
}

impl LimitState {
    pub fn note(&self) -> Option<&'static str> {
        self.note
    }

    // Drunkenness for chat: the 5-hour window, unless it has already reset.
    pub fn five_hour_percent(&self) -> Option<u64> {
        let w = self.five_hour.as_ref()?;
        let now = OffsetDateTime::now_utc().unix_timestamp();
        if w.resets_at.is_some_and(|r| r <= now) {
            return None;
        }
        Some(w.used_percent.round().clamp(0., 100.) as u64)
    }
}

fn used(w: &Option<UsageWindow>) -> Option<(f64, Option<i64>)> {
    w.as_ref().map(|w| (w.used_percent, w.resets_at))
}

// Either window going up within the same reset period means Claude was used.
fn rose(prev: &LimitState, next: &LimitState) -> bool {
    let up = |a: Option<(f64, Option<i64>)>, b: Option<(f64, Option<i64>)>| match (a, b) {
        (Some((a, ra)), Some((b, rb))) => {
            let same = match (ra, rb) {
                (Some(x), Some(y)) => (x - y).abs() < 600,
                _ => true,
            };
            if same {
                b > a + 1e-9
            } else {
                // A fresh window that is already above zero was used just now.
                rb > ra && b > 0.
            }
        }
        _ => false,
    };
    up(used(&prev.five_hour), used(&next.five_hour)) || up(used(&prev.week), used(&next.week))
}

#[derive(Default)]
struct LimitInner {
    state: Option<LimitState>,
    last_good: Option<LimitState>,
    activity: u64,
    active_at: Option<i64>,
    web_at: Option<Instant>,
}

// Two sources feed the same numbers: the Claude Code token (api.anthropic.com)
// and the browser extension (claude.ai). Whichever answered last wins; rises are
// counted across both so chat activity is not missed or doubled.
#[derive(Default, Clone)]
pub struct Limits(Arc<Mutex<LimitInner>>, Arc<(Mutex<bool>, Condvar)>);
impl Limits {
    // Record a fresh result and cut the poll loop's current wait short, so a
    // backoff from an expired token does not outlive the refresh.
    pub fn record_now(&self, state: LimitState) {
        self.record(state, false);
        let (lock, wake) = &*self.1;
        if let Ok(mut kicked) = lock.lock() {
            *kicked = true;
            wake.notify_all();
        }
    }
    fn sleep(&self, wait: Duration) {
        let (lock, wake) = &*self.1;
        let Ok(kicked) = lock.lock() else {
            std::thread::sleep(wait);
            return;
        };
        if let Ok((mut kicked, _)) = wake.wait_timeout_while(kicked, wait, |k| !*k) {
            *kicked = false;
        }
    }
    pub fn latest(&self) -> Option<LimitState> {
        self.0.lock().ok()?.state.clone()
    }
    pub fn web_fresh(&self) -> bool {
        self.0
            .lock()
            .ok()
            .and_then(|i| i.web_at)
            .is_some_and(|t| t.elapsed() < WEB_FRESH)
    }
    pub fn record_web(&self, state: LimitState) {
        self.record(state, true);
    }
    fn record(&self, mut state: LimitState, from_web: bool) {
        let Ok(mut inner) = self.0.lock() else { return };
        if state.note.is_none() {
            if inner.last_good.as_ref().is_some_and(|prev| rose(prev, &state)) {
                inner.activity += 1;
                inner.active_at = Some(OffsetDateTime::now_utc().unix_timestamp());
            }
            inner.last_good = Some(state.clone());
            if from_web {
                inner.web_at = Some(Instant::now());
            }
        } else if matches!(state.note, Some("查询失败" | "查询过频")) {
            // Keep the last good numbers through a transient failure; the
            // frontend still hides each window once its reset time has passed.
            if let Some(prev) = &inner.last_good {
                state.five_hour = prev.five_hour.clone();
                state.week = prev.week.clone();
            }
        }
        state.activity = inner.activity;
        state.active_at = inner.active_at;
        inner.state = Some(state);
    }
}

// While the extension reports usage, the token route stays quiet.
const WEB_FRESH: Duration = Duration::from_secs(180);

#[derive(Deserialize)]
struct Credentials {
    #[serde(rename = "claudeAiOauth")]
    oauth: Option<OAuth>,
}
#[derive(Deserialize)]
struct OAuth {
    #[serde(rename = "accessToken")]
    access_token: Option<String>,
    #[serde(rename = "expiresAt")]
    expires_at: Option<i64>,
}

#[derive(Debug, PartialEq)]
enum Token {
    Ready(String),
    Expired,
    Missing,
}

fn parse_token(data: &[u8], now_ms: i64) -> Token {
    let Some(oauth) = serde_json::from_slice::<Credentials>(data)
        .ok()
        .and_then(|c| c.oauth)
    else {
        return Token::Missing;
    };
    let Some(token) = oauth.access_token.filter(|t| {
        !t.is_empty() && t.bytes().all(|b| b.is_ascii_graphic())
    }) else {
        return Token::Missing;
    };
    if oauth.expires_at.is_some_and(|at| at <= now_ms) {
        return Token::Expired;
    }
    Token::Ready(token)
}

#[derive(Deserialize)]
struct UsageResponse {
    five_hour: Option<Bucket>,
    seven_day: Option<Bucket>,
}
#[derive(Deserialize)]
struct Bucket {
    utilization: Option<f64>,
    resets_at: Option<String>,
}

fn window(bucket: Option<Bucket>, minutes: u32) -> Option<UsageWindow> {
    let bucket = bucket?;
    let used = bucket.utilization.filter(|v| v.is_finite() && *v >= 0.)?;
    Some(UsageWindow {
        window_minutes: minutes,
        used_percent: used.min(100.),
        resets_at: bucket
            .resets_at
            .as_deref()
            .and_then(|v| OffsetDateTime::parse(v, &Rfc3339).ok())
            .map(|t| t.unix_timestamp()),
    })
}

pub fn parse_usage(data: &[u8]) -> Option<LimitState> {
    let usage: UsageResponse = serde_json::from_slice(data).ok()?;
    Some(LimitState {
        five_hour: window(usage.five_hour, 300),
        week: window(usage.seven_day, 10080),
        ..Default::default()
    })
}

#[cfg(windows)]
fn https_get(host: &str, path: &str, headers: &str) -> Result<(u32, Vec<u8>), ()> {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Networking::WinHttp::*;
    struct Handle(*mut c_void);
    impl Drop for Handle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: each handle comes from WinHttpOpen/Connect/OpenRequest.
                unsafe { WinHttpCloseHandle(self.0) };
            }
        }
    }
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }
    let (agent, host, verb, path) = (wide("FemmeSoule"), wide(host), wide("GET"), wide(path));
    let mut extra = wide(headers);
    // SAFETY: every buffer outlives the call that reads it; handles close on drop.
    let result = unsafe {
        (|| {
            let session = Handle(WinHttpOpen(
                agent.as_ptr(),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                null(),
                null(),
                0,
            ));
            if session.0.is_null() {
                return Err(());
            }
            WinHttpSetTimeouts(session.0, 10_000, 10_000, 10_000, 15_000);
            let connect = Handle(WinHttpConnect(
                session.0,
                host.as_ptr(),
                INTERNET_DEFAULT_HTTPS_PORT,
                0,
            ));
            if connect.0.is_null() {
                return Err(());
            }
            let request = Handle(WinHttpOpenRequest(
                connect.0,
                verb.as_ptr(),
                path.as_ptr(),
                null(),
                null(),
                null(),
                WINHTTP_FLAG_SECURE,
            ));
            if request.0.is_null() {
                return Err(());
            }
            // Never follow a redirect with the bearer token, and keep no cookies.
            let disable: u32 = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES;
            WinHttpSetOption(
                request.0,
                WINHTTP_OPTION_DISABLE_FEATURE,
                &disable as *const u32 as *const c_void,
                4,
            );
            if WinHttpSendRequest(request.0, extra.as_ptr(), u32::MAX, null(), 0, 0, 0) == 0
                || WinHttpReceiveResponse(request.0, null_mut()) == 0
            {
                return Err(());
            }
            let mut status = 0u32;
            let mut size = 4u32;
            if WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                null(),
                &mut status as *mut u32 as *mut c_void,
                &mut size,
                null_mut(),
            ) == 0
            {
                return Err(());
            }
            let mut body = Vec::new();
            loop {
                let mut available = 0u32;
                if WinHttpQueryDataAvailable(request.0, &mut available) == 0 {
                    return Err(());
                }
                if available == 0 {
                    break;
                }
                let start = body.len();
                body.resize(start + available as usize, 0);
                let mut read = 0u32;
                if WinHttpReadData(
                    request.0,
                    body[start..].as_mut_ptr() as *mut c_void,
                    available,
                    &mut read,
                ) == 0
                {
                    return Err(());
                }
                body.truncate(start + read as usize);
                if read == 0 || body.len() > 256 * 1024 {
                    break;
                }
            }
            Ok((status, body))
        })()
    };
    extra.iter_mut().for_each(|c| *c = 0);
    result
}
#[cfg(not(windows))]
fn https_get(_: &str, _: &str, _: &str) -> Result<(u32, Vec<u8>), ()> {
    Err(())
}

// The OAuth usage endpoint answers 429 when polled every minute, so stay at a
// few minutes while Claude is open and back off hard on 429. The browser
// extension is the fast path for chat; this route is the fallback.
const BUSY_POLL: Duration = Duration::from_secs(180);
const IDLE_POLL: Duration = Duration::from_secs(600);

pub(crate) fn fetch_limits() -> (LimitState, Duration) {
    let note = |text| LimitState {
        note: Some(text),
        ..Default::default()
    };
    let Some(file) = home().map(|h| h.join(".credentials.json")) else {
        return (note("未找到 Claude 目录"), Duration::from_secs(300));
    };
    let Ok(data) = fs::read(&file) else {
        return (note("需登录 Claude Code"), Duration::from_secs(120));
    };
    let now_ms = OffsetDateTime::now_utc().unix_timestamp() * 1000;
    let token = match parse_token(&data, now_ms) {
        Token::Ready(t) => t,
        Token::Expired => return (note("凭据过期"), Duration::from_secs(60)),
        Token::Missing => return (note("需登录 Claude Code"), Duration::from_secs(120)),
    };
    let headers = format!(
        "Authorization: Bearer {token}\r\nanthropic-beta: oauth-2025-04-20\r\nAccept: application/json\r\n"
    );
    drop(token);
    match https_get("api.anthropic.com", "/api/oauth/usage", &headers) {
        Ok((200, body)) => match parse_usage(&body) {
            Some(state) => (state, BUSY_POLL),
            None => (note("格式未知"), Duration::from_secs(600)),
        },
        Ok((401 | 403, _)) => (note("凭据过期"), Duration::from_secs(120)),
        Ok((429, _)) => (note("查询过频"), Duration::from_secs(900)),
        _ => (note("查询失败"), Duration::from_secs(120)),
    }
}

pub fn watch_limits(limits: Limits) {
    if env::var("FAM_CLAUDE_LIMITS").is_ok_and(|v| v == "0" || v.eq_ignore_ascii_case("off")) {
        return;
    }
    loop {
        if limits.web_fresh() {
            limits.sleep(BUSY_POLL);
            continue;
        }
        let (state, wait) = fetch_limits();
        limits.record(state, false);
        let wait = if wait == BUSY_POLL && !claude_process() {
            IDLE_POLL
        } else {
            wait
        };
        limits.sleep(wait);
    }
}
