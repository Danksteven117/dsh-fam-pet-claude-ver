use super::*;
use std::io::Write;

const PROMPT: &[u8] = br#"{"type":"user","cwd":"C:\\Users\\me\\proj\\pet","sessionId":"s","timestamp":"2026-12-12T12:00:00.000Z","message":{"role":"user","content":"fix the bug"}}
"#;
const REPLY_TOOL: &[u8] = br#"{"type":"assistant","timestamp":"2026-12-12T12:00:02.000Z","message":{"id":"msg_1","model":"claude-sonnet-4-5","stop_reason":null,"content":[{"type":"tool_use","id":"t","name":"Bash","input":{"command":"secret"}}],"usage":{"input_tokens":10,"cache_creation_input_tokens":1000,"cache_read_input_tokens":19000,"output_tokens":90}}}
"#;
const TOOL_OK: &[u8] = br#"{"type":"user","message":{"role":"user","content":[{"tool_use_id":"t","type":"tool_result","content":"private output","is_error":false}]}}
"#;
const TOOL_FAIL: &[u8] = br#"{"type":"user","message":{"role":"user","content":[{"tool_use_id":"t","type":"tool_result","content":[{"type":"text","text":"boom"}],"is_error":true}]}}
"#;
const REPLY_END: &[u8] = br#"{"type":"assistant","message":{"id":"msg_2","model":"claude-sonnet-4-5","stop_reason":"end_turn","content":[{"type":"text","text":"done"}],"usage":{"input_tokens":5,"cache_read_input_tokens":40000,"output_tokens":995}}}
"#;

#[test]
fn context_is_last_request_over_window_and_titles_skip_bodies() {
    let mut s = Snapshot::default();
    s.apply(PROMPT);
    assert!(s.running);
    assert_eq!(s.folder.as_deref(), Some("pet"));
    assert_eq!(
        s.active_at,
        Some(SystemTime::UNIX_EPOCH + Duration::from_secs(1797076800))
    );
    s.apply(REPLY_TOOL);
    assert_eq!(s.used, Some(20100));
    assert_eq!(s.capacity, Some(200_000));
    assert_eq!(s.action, Some("drink"));
    s.apply(br#"{"type":"summary","summary":"Fix desktop pet bug","leafUuid":"x"}"#);
    assert_eq!(s.label().as_deref(), Some("Fix desktop pet bug"));
    s.apply(br#"{"type":"custom-title","customTitle":"  my rename  "}"#);
    assert_eq!(s.label().as_deref(), Some("my rename"));
    s.apply(b"broken");
    assert!(s.running);
}

#[test]
fn large_prompts_imply_the_million_token_window() {
    let mut s = Snapshot::default();
    s.apply(br#"{"type":"assistant","message":{"id":"m","model":"claude-sonnet-4-5","usage":{"input_tokens":5,"cache_read_input_tokens":300000,"output_tokens":10}}}"#);
    assert_eq!(s.capacity, Some(1_000_000));
}

#[test]
fn turn_events_map_to_actions_with_priority() {
    let mut s = Snapshot::default();
    s.apply(PROMPT);
    s.apply(REPLY_TOOL);
    s.apply(TOOL_OK);
    assert_eq!(s.action, Some("drink"));
    s.apply(TOOL_FAIL);
    assert_eq!(s.action, Some("puke"));
    // Same message id again does not drink twice, and does not downgrade.
    s.apply(REPLY_TOOL);
    assert_eq!(s.action, Some("puke"));
    s.apply(REPLY_END);
    assert!(!s.running);
    assert_eq!(s.action, Some("cheer"));
    assert_eq!(s.used, Some(41000));
    s.apply(br#"{"type":"system","subtype":"compact_boundary","content":"Conversation compacted"}"#);
    s.apply(br#"{"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user]"}]}}"#);
    assert_eq!(s.action, Some("compaction"));
    assert_eq!(s.used, None);
    let mut s = Snapshot::default();
    s.apply(PROMPT);
    s.apply(br#"{"type":"user","message":{"role":"user","content":"[Request interrupted by user for tool use]"}}"#);
    assert!(!s.running);
    assert_eq!(s.action, Some("interrupt"));
}

#[test]
fn sidechains_meta_and_local_commands_do_not_drive_the_pet() {
    let mut s = Snapshot::default();
    s.apply(br#"{"type":"user","isMeta":true,"message":{"role":"user","content":"Caveat"}}"#);
    s.apply(br#"{"type":"user","message":{"role":"user","content":"<command-name>/model</command-name>"}}"#);
    s.apply(br#"{"type":"user","message":{"role":"user","content":"<local-command-stdout>ok</local-command-stdout>"}}"#);
    assert!(!s.running);
    s.apply(br#"{"type":"assistant","isSidechain":true,"message":{"id":"sub","usage":{"input_tokens":150000}}}"#);
    assert_eq!(s.used, None);
    assert_eq!(s.action, None);
    s.apply(br#"{"type":"assistant","message":{"id":"e","model":"<synthetic>","usage":{"input_tokens":0}}}"#);
    assert_eq!(s.action, None);
}

#[test]
fn text_only_reply_without_stop_reason_settles_after_quiet_period() {
    let path = std::env::temp_dir().join(format!("fam-claude-settle-{}.jsonl", std::process::id()));
    let mut file = File::options().read(true).write(true).create_new(true).open(&path).unwrap();
    let mut tail = Tail::default();
    let step = |tail: &mut Tail, file: &mut File| {
        let len = file.metadata().unwrap().len();
        tail.update(file, len).unwrap();
    };
    file.write_all(b"{}\n").unwrap();
    step(&mut tail, &mut file);
    file.write_all(PROMPT).unwrap();
    file.write_all(br#"{"type":"assistant","message":{"id":"m3","stop_reason":null,"content":[{"type":"text","text":"hi"}],"usage":{"input_tokens":3}}}
"#).unwrap();
    step(&mut tail, &mut file);
    assert!(tail.snapshot.running && tail.snapshot.settling);
    tail.grew = Some(Instant::now() - SETTLE);
    step(&mut tail, &mut file);
    assert!(!tail.snapshot.running);
    assert_eq!(tail.snapshot.action, Some("cheer"));
    step(&mut tail, &mut file);
    assert_eq!(tail.snapshot.action, None);
    drop(file);
    fs::remove_file(path).unwrap();
}

#[test]
fn incremental_reads_ignore_history_and_wait_for_newline() {
    let path = std::env::temp_dir().join(format!("fam-claude-{}.jsonl", std::process::id()));
    let mut file = File::options().read(true).write(true).create_new(true).open(&path).unwrap();
    let mut tail = Tail::default();
    let mut append = |tail: &mut Tail, data: &[u8]| {
        file.seek(SeekFrom::End(0)).unwrap();
        file.write_all(data).unwrap();
        let length = file.metadata().unwrap().len();
        tail.update(&mut file, length).unwrap();
    };
    // History that ends in a finished reply: no replayed action, not running.
    append(&mut tail, &[PROMPT, REPLY_TOOL, REPLY_END].concat());
    assert_eq!(tail.snapshot.action, None);
    assert!(!tail.snapshot.running);
    append(&mut tail, br#"{"type":"user","message":{"role":"user","content":"again"#);
    assert!(!tail.snapshot.running);
    append(&mut tail, b"\"}}\n");
    assert!(tail.snapshot.running);
    append(&mut tail, TOOL_FAIL);
    assert_eq!(tail.snapshot.action, Some("puke"));
    append(&mut tail, b"");
    assert_eq!(tail.snapshot.action, None);
    drop(file);
    fs::remove_file(path).unwrap();
}

#[test]
fn newest_main_transcript_wins_and_subagents_are_skipped() {
    let root = std::env::temp_dir().join(format!("fam-claude-projects-{}", std::process::id()));
    let a = root.join("C--proj-a");
    let b = root.join("C--proj-b");
    fs::create_dir_all(a.join("s1").join("subagents")).unwrap();
    fs::create_dir_all(&b).unwrap();
    fs::write(a.join("s1.jsonl"), PROMPT).unwrap();
    fs::write(b.join("s2.jsonl"), PROMPT).unwrap();
    fs::write(b.join("agent-x.jsonl"), PROMPT).unwrap();
    fs::write(a.join("s1").join("subagents").join("agent-y.jsonl"), PROMPT).unwrap();
    let mut activity = Activity::new();
    let now = SystemTime::now();
    let first = latest(&root, None, &mut activity, now).unwrap().1;
    assert!(first.ends_with("s1.jsonl") || first.ends_with("s2.jsonl"));
    // Growth observed later ranks above an unchanged file.
    fs::write(a.join("s1.jsonl"), [PROMPT, PROMPT].concat()).unwrap();
    let later = now + Duration::from_secs(60);
    assert!(latest(&root, None, &mut activity, later).unwrap().1.ends_with("s1.jsonl"));
    assert!(latest(&root, Some("s2"), &mut activity, later).unwrap().1.ends_with("s2.jsonl"));
    assert!(latest(&root, Some("nope"), &mut activity, later).is_none());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn head_titles_find_summary_and_folder() {
    let path = std::env::temp_dir().join(format!("fam-claude-head-{}.jsonl", std::process::id()));
    fs::write(&path, [&br#"{"type":"summary","summary":"Pet work","leafUuid":"x"}
"#[..], PROMPT].concat()).unwrap();
    let mut s = Snapshot::default();
    head_titles(&path, &mut s);
    assert_eq!(s.label().as_deref(), Some("Pet work"));
    assert_eq!(s.folder.as_deref(), Some("pet"));
    fs::remove_file(path).unwrap();
}

#[test]
fn credentials_and_usage_payloads() {
    let creds = br#"{"claudeAiOauth":{"accessToken":"sk-ant-oat01-abc","refreshToken":"r","expiresAt":2000,"scopes":["user:inference"]}}"#;
    assert_eq!(parse_token(creds, 1000), Token::Ready("sk-ant-oat01-abc".into()));
    assert_eq!(parse_token(creds, 2000), Token::Expired);
    assert_eq!(parse_token(b"{}", 0), Token::Missing);
    assert_eq!(parse_token(br#"{"claudeAiOauth":{"accessToken":"bad\r\nX: y"}}"#, 0), Token::Missing);
    let state = parse_usage(br#"{"five_hour":{"utilization":42.5,"resets_at":"2026-12-12T12:00:00.123456+00:00"},"seven_day":{"utilization":18,"resets_at":null},"seven_day_opus":null,"extra":1}"#).unwrap();
    let five = state.five_hour.unwrap();
    assert_eq!(five.used_percent, 42.5);
    assert_eq!(five.window_minutes, 300);
    assert_eq!(five.resets_at, Some(1797076800));
    assert_eq!(state.week.unwrap().used_percent, 18.);
    let empty = parse_usage(br#"{"five_hour":null}"#).unwrap();
    assert_eq!(empty, LimitState::default());
    assert!(parse_usage(b"<html>").is_none());
    let json = serde_json::to_value(LimitState { note: Some("凭据过期"), ..Default::default() }).unwrap();
    assert_eq!(json, serde_json::json!({"fiveHour": null, "week": null, "note": "凭据过期", "activity": 0, "activeAt": null}));
}

#[test]
fn quota_rises_mark_chat_activity_but_resets_do_not() {
    let at = |five: f64, reset: i64, week: f64| LimitState {
        five_hour: Some(UsageWindow { window_minutes: 300, used_percent: five, resets_at: Some(reset) }),
        week: Some(UsageWindow { window_minutes: 10080, used_percent: week, resets_at: None }),
        ..Default::default()
    };
    assert!(!rose(&at(10., 1000, 5.), &at(10., 1000, 5.)));
    assert!(rose(&at(10., 1000, 5.), &at(11., 1000, 5.)));
    assert!(rose(&at(10., 1000, 5.), &at(10., 1030, 6.)), "weekly rise counts, small reset jitter ignored");
    assert!(!rose(&at(40., 1000, 5.), &at(0., 19000, 5.)), "a window reset is not usage");
    assert!(rose(&at(40., 1000, 5.), &at(2., 19000, 5.)), "a new window already used");
    assert!(!rose(&LimitState::default(), &at(10., 1000, 5.)));
}

#[test]
fn limits_merge_sources_and_count_rises_once() {
    let limits = Limits::default();
    let at = |five: f64| LimitState {
        five_hour: Some(UsageWindow { window_minutes: 300, used_percent: five, resets_at: Some(5000) }),
        ..Default::default()
    };
    limits.record(at(10.), false);
    assert!(!limits.web_fresh());
    limits.record_web(at(10.));
    assert!(limits.web_fresh());
    assert_eq!(limits.latest().unwrap().activity, 0, "same numbers from the other source");
    limits.record_web(at(12.));
    let state = limits.latest().unwrap();
    assert_eq!(state.activity, 1);
    assert!(state.active_at.is_some());
    limits.record(LimitState { note: Some("查询失败"), ..Default::default() }, false);
    let kept = limits.latest().unwrap();
    assert_eq!(kept.five_hour.unwrap().used_percent, 12.);
    assert_eq!(kept.activity, 1);
}

#[test]
fn context_window_priority_panel_then_env_then_model_tag_then_guess() {
    let sonnet = Some("claude-sonnet-4-5-20250929");
    assert_eq!(resolve_context(0, None, sonnet, 150_000), 200_000);
    assert_eq!(resolve_context(0, None, sonnet, 250_000), 1_000_000, "old guess kept");
    assert_eq!(resolve_context(0, None, Some("claude-sonnet-4-5[1m]"), 5), 1_000_000);
    assert_eq!(resolve_context(0, None, Some("claude-x[400K]"), 5), 400_000);
    assert_eq!(resolve_context(0, None, Some("claude-x[400k]"), 450_000), 450_000, "never below what was used");
    assert_eq!(resolve_context(0, Some(400_000), Some("claude-x[1m]"), 5), 400_000, "env beats the tag");
    assert_eq!(resolve_context(0, Some(0), sonnet, 5), 200_000, "env 0 is ignored");
    assert_eq!(resolve_context(400_000, Some(1_000_000), Some("claude-x[1m]"), 250_000), 400_000, "panel wins");
    for bad in ["claude-sonnet-4-5", "x[1g]", "x[]", "x[k]", "x[99999999999m]", "x[1m"] {
        assert_eq!(model_window(bad), None, "{bad}");
    }
}

#[test]
fn panel_context_values_outside_range_mean_automatic() {
    assert_eq!(panel_value(Some(400_000)), 400_000);
    assert_eq!(panel_value(Some(1_000_000)), 1_000_000);
    assert_eq!(panel_value(None), 0);
    assert_eq!(panel_value(Some(0)), 0);
    assert_eq!(panel_value(Some(50_000_000)), 0);
}

#[test]
fn claude_windows_are_visible_uncloaked_titled_claude_exe() {
    let exe = Some(r"C:\Users\me\AppData\Local\AnthropicClaude\app-1.0\Claude.exe");
    assert!(is_claude_window(true, false, 6, exe));
    assert!(!is_claude_window(false, false, 6, exe), "hidden to tray");
    assert!(!is_claude_window(true, true, 6, exe), "cloaked");
    assert!(!is_claude_window(true, false, 0, exe), "untitled helper");
    assert!(!is_claude_window(true, false, 6, Some(r"C:\Windows\explorer.exe")));
    assert!(!is_claude_window(true, false, 6, Some(r"C:\x\notclaude.exe")));
    assert!(!is_claude_window(true, false, 6, None), "process not readable");
    assert!(exe_is_claude("claude.exe") && exe_is_claude("/opt/x/CLAUDE.EXE"));
}

#[test]
fn cli_activity_counts_only_recent_writes() {
    let now = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
    assert!(any_recent([now - Duration::from_secs(3)], now, CLI_RECENT));
    assert!(any_recent([now - CLI_RECENT], now, CLI_RECENT));
    assert!(!any_recent([now - Duration::from_secs(11), now - Duration::from_secs(600)], now, CLI_RECENT));
    assert!(any_recent([now + Duration::from_secs(2)], now, CLI_RECENT), "clock skew: a future mtime is recent");
    assert!(!any_recent(std::iter::empty(), now, CLI_RECENT));
}

#[test]
fn refresh_transcripts_are_never_followed() {
    let root = std::env::temp_dir().join(format!("fam-claude-relogin-{}", std::process::id()));
    let mine = root.join("C--proj-pet");
    let refresh = root.join("C--Users-me-AppData-Local-Temp-femmesoule-relogin");
    fs::create_dir_all(&mine).unwrap();
    fs::create_dir_all(&refresh).unwrap();
    fs::write(mine.join("s1.jsonl"), PROMPT).unwrap();
    let mut activity = Activity::new();
    let now = SystemTime::now();
    latest(&root, None, &mut activity, now);
    fs::write(refresh.join("r.jsonl"), PROMPT).unwrap();
    let later = now + Duration::from_secs(60);
    assert!(latest(&root, None, &mut activity, later).unwrap().1.ends_with("s1.jsonl"));
    assert!(latest(&root, Some("r"), &mut activity, later).is_none());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn record_now_cuts_the_poll_wait_short() {
    let limits = Limits::default();
    let sleeper = limits.clone();
    let start = Instant::now();
    let handle = std::thread::spawn(move || sleeper.sleep(Duration::from_secs(30)));
    std::thread::sleep(Duration::from_millis(100));
    limits.record_now(LimitState::default());
    handle.join().unwrap();
    assert!(start.elapsed() < Duration::from_secs(5));
    assert!(limits.latest().is_some());
}
