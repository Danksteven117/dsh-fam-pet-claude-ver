// 「刷新登录」: run `claude -p "ok"` once so Claude Code renews its own token in
// .credentials.json. The pet never reads the refresh token or writes the file;
// it only starts the user's Claude Code CLI when the button is clicked, hides
// its window, discards its output and looks at the exit code.
//
// The run writes a transcript under projects/<slug of the work dir>. That
// folder is skipped when choosing a session to follow and when deciding
// whether the CLI is active, so a refresh never switches sessions, fires
// actions or wakes the pet from sleep.
use crate::claude::{fetch_limits, Limits};
#[cfg(test)]
mod tests;
use std::{
    env,
    ffi::OsStr,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

// Lowercase letters and a hyphen only, so Claude Code's project slug for the
// folder ends with exactly this text.
pub const WORK_DIR: &str = "femmesoule-relogin";
// CLI activity is ignored this long after a refresh ends.
const QUIET_AFTER: u64 = 10;

pub fn is_relogin_project(name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(WORK_DIR)
}

// Claude Desktop ships its own claude.exe, and its Code tab bundles a Claude
// Code engine under Claude-Data; neither is the user's CLI.
fn is_desktop_app(path: &Path) -> bool {
    let p = path.to_string_lossy().to_ascii_lowercase().replace('/', "\\");
    ["\\anthropicclaude\\", "\\windowsapps\\", "\\claude-data\\"]
        .iter()
        .any(|part| p.contains(part))
}

// In order: the native installer's location, then PATH (exe before cmd).
pub fn candidates(profile: Option<&Path>, path_var: Option<&OsStr>) -> Vec<PathBuf> {
    let mut list: Vec<PathBuf> = profile
        .map(|p| p.join(".local").join("bin").join("claude.exe"))
        .into_iter()
        .collect();
    if let Some(path_var) = path_var {
        for dir in env::split_paths(path_var).filter(|d| !d.as_os_str().is_empty()) {
            list.push(dir.join("claude.exe"));
            list.push(dir.join("claude.cmd"));
        }
    }
    list.retain(|p| !is_desktop_app(p));
    list
}

pub fn find_cli(candidates: &[PathBuf], exists: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    candidates.iter().find(|p| exists(p)).cloned()
}

// One refresh at a time; a second click while one runs is ignored.
pub struct Gate(AtomicBool);
pub struct Pass<'a>(&'a Gate);
impl Gate {
    pub const fn new() -> Self {
        Self(AtomicBool::new(false))
    }
    pub fn try_enter(&self) -> Option<Pass<'_>> {
        self.0
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Pass(self))
    }
    pub fn busy(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}
impl Default for Gate {
    fn default() -> Self {
        Self::new()
    }
}
impl Drop for Pass<'_> {
    fn drop(&mut self) {
        self.0 .0.store(false, Ordering::Release);
    }
}
static GATE: Gate = Gate::new();

static QUIET_UNTIL: AtomicU64 = AtomicU64::new(0);
fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default()
}
fn quiet_at(until: u64, busy: bool, now: u64) -> bool {
    busy || now < until
}
// True while a refresh runs and for a few seconds after.
pub fn cli_quiet() -> bool {
    quiet_at(QUIET_UNTIL.load(Ordering::Relaxed), GATE.busy(), now_secs())
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Run {
    Exited { success: bool },
    TimedOut,
    Failed,
}

pub const NOT_FOUND: &str = "未找到 Claude Code 命令行";
pub const RELOGIN: &str = "刷新失败，请在终端运行 claude 重新登录";
pub const TIMED_OUT: &str = "刷新超时，请在终端运行 claude 重新登录";
pub const BUSY: &str = "正在刷新";

// Judged by the credentials afterwards, not by the CLI's exit code alone: the
// point is a usable token. A transient query error after a clean run counts.
pub fn verdict(run: Run, note_after: Option<&str>) -> Result<(), &'static str> {
    match note_after {
        None => Ok(()),
        Some("凭据过期" | "需登录 Claude Code" | "未找到 Claude 目录") => Err(match run {
            Run::TimedOut => TIMED_OUT,
            _ => RELOGIN,
        }),
        Some(_) => match run {
            Run::Exited { success: true } => Ok(()),
            Run::TimedOut => Err(TIMED_OUT),
            _ => Err(RELOGIN),
        },
    }
}

#[cfg(windows)]
fn run_cli(cli: &Path, dir: &Path) -> Run {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const TIMEOUT: Duration = Duration::from_secs(90);
    let Ok(mut child) = Command::new(cli)
        .args(["-p", "ok"])
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
    else {
        return Run::Failed;
    };
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Run::Exited { success: status.success() },
            Ok(None) if start.elapsed() >= TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                return Run::TimedOut;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(_) => return Run::Failed,
        }
    }
}
#[cfg(not(windows))]
fn run_cli(_: &Path, _: &Path) -> Run {
    Run::Failed
}

pub fn refresh(limits: &Limits) -> Result<(), &'static str> {
    let _pass = GATE.try_enter().ok_or(BUSY)?;
    let profile = env::var_os("USERPROFILE").map(PathBuf::from);
    let path_var = env::var_os("PATH");
    let list = candidates(profile.as_deref(), path_var.as_deref());
    let cli = find_cli(&list, |p| p.is_file()).ok_or(NOT_FOUND)?;
    let dir = env::temp_dir().join(WORK_DIR);
    std::fs::create_dir_all(&dir).map_err(|_| RELOGIN)?;
    let run = run_cli(&cli, &dir);
    QUIET_UNTIL.store(now_secs() + QUIET_AFTER, Ordering::Relaxed);
    // Read the file again and query at once; the poll loop restarts its wait.
    let (state, _) = fetch_limits();
    let note = state.note();
    limits.record_now(state);
    verdict(run, note)
}
