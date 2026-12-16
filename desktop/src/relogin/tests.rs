use super::*;
use std::ffi::OsString;

fn path_var(dirs: &[&str]) -> OsString {
    env::join_paths(dirs).unwrap()
}

#[test]
fn cli_candidates_prefer_native_install_and_skip_claude_desktop() {
    let profile = Path::new("/home/me");
    let var = path_var(&[
        "/home/me/AppData/Local/AnthropicClaude/app-0.9",
        "/home/me/AppData/Local/Microsoft/WindowsApps",
        "",
        "/home/me/AppData/Roaming/npm",
    ]);
    let list = candidates(Some(profile), Some(&var));
    assert_eq!(
        list,
        vec![
            profile.join(".local").join("bin").join("claude.exe"),
            PathBuf::from("/home/me/AppData/Roaming/npm/claude.exe"),
            PathBuf::from("/home/me/AppData/Roaming/npm/claude.cmd"),
        ]
    );
    assert!(is_desktop_app(Path::new(r"C:\Users\me\AppData\Local\AnthropicClaude\claude.exe")));
    assert!(is_desktop_app(Path::new(r"C:\Program Files\WindowsApps\Claude_1.0\claude.exe")));
    assert!(is_desktop_app(Path::new(r"C:\Users\me\AppData\Local\Claude-Data\x\claude-code\2.1.345\claude.exe")));
    assert!(!is_desktop_app(Path::new(r"C:\Users\me\.local\bin\claude.exe")));
    assert!(candidates(None, None).is_empty());
}

#[test]
fn find_cli_returns_the_first_existing_candidate() {
    let list = candidates(Some(Path::new("/p")), Some(&path_var(&["/a", "/b"])));
    let only_cmd = |p: &Path| p == Path::new("/b/claude.cmd");
    assert_eq!(find_cli(&list, only_cmd), Some(PathBuf::from("/b/claude.cmd")));
    let native_and_npm = |p: &Path| p.ends_with(".local/bin/claude.exe") || p.starts_with("/a");
    assert_eq!(find_cli(&list, native_and_npm), Some(PathBuf::from("/p/.local/bin/claude.exe")));
    assert_eq!(find_cli(&list, |_| false), None);
}

#[test]
fn gate_allows_one_refresh_at_a_time() {
    let gate = Gate::new();
    let first = gate.try_enter();
    assert!(first.is_some() && gate.busy());
    assert!(gate.try_enter().is_none(), "second click ignored");
    drop(first);
    assert!(!gate.busy());
    assert!(gate.try_enter().is_some(), "free again once finished");
}

#[test]
fn verdict_trusts_the_credentials_afterwards() {
    let ok = Run::Exited { success: true };
    let bad = Run::Exited { success: false };
    assert_eq!(verdict(ok, None), Ok(()));
    assert_eq!(verdict(bad, None), Ok(()), "token is fine even if the CLI complained");
    assert_eq!(verdict(ok, Some("凭据过期")), Err(RELOGIN));
    assert_eq!(verdict(Run::TimedOut, Some("凭据过期")), Err(TIMED_OUT));
    assert_eq!(verdict(Run::Failed, Some("需登录 Claude Code")), Err(RELOGIN));
    assert_eq!(verdict(ok, Some("查询失败")), Ok(()), "transient query error after a clean run");
    assert_eq!(verdict(bad, Some("查询过频")), Err(RELOGIN));
    assert_eq!(verdict(Run::TimedOut, Some("查询失败")), Err(TIMED_OUT));
}

#[test]
fn refresh_transcripts_and_activity_are_ignored() {
    assert!(is_relogin_project("C--Users-me-AppData-Local-Temp-femmesoule-relogin"));
    assert!(is_relogin_project("C--Users-STEVEN~1-AppData-Local-Temp-FemmeSoule-Relogin"));
    assert!(!is_relogin_project("C--APP-And-Stuff-FemmeSoule"));
    assert!(quiet_at(0, true, 100), "while running");
    assert!(quiet_at(105, false, 100), "a few seconds after");
    assert!(!quiet_at(100, false, 100));
}
