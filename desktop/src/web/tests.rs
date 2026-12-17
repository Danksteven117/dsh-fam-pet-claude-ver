use super::*;

fn message(json: &str) -> Message {
    serde_json::from_str(json).unwrap()
}

#[test]
fn http_requests_are_parsed_incrementally_and_bounded() {
    let full = b"POST /v1/claude-web HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: chrome-extension://abc\r\nContent-Length: 2\r\n\r\n{}";
    assert_eq!(parse(&full[..20]), Parse::More);
    assert_eq!(parse(&full[..full.len() - 1]), Parse::More);
    let Parse::Done(r) = parse(full) else { panic!() };
    assert_eq!((r.method, r.path, r.origin, r.body), ("POST", "/v1/claude-web", Some("chrome-extension://abc"), &b"{}"[..]));
    assert_eq!(parse(b"POST / HTTP/1.1\r\nContent-Length: 999999999\r\n\r\n"), Parse::Bad);
    assert_eq!(parse(&[b'a'; 9000]), Parse::Bad);
}

#[test]
fn tab_events_become_single_actions_and_tabs_expire() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"state","tab":1,"title":"写周报","streaming":false,"visible":true}"#), &limits, t0);
    let s = web.snapshot(t0).unwrap();
    assert_eq!((s.title.as_deref(), s.running, s.action), (Some("写周报"), false, None));
    web.apply(message(r#"{"type":"state","tab":2,"title":"后台","streaming":true,"visible":false,"event":"start"}"#), &limits, t0);
    let s = web.snapshot(t0).unwrap();
    assert_eq!((s.title.as_deref(), s.running, s.action), (Some("后台"), true, Some("drink")), "the writing tab wins");
    assert_eq!(web.snapshot(t0).unwrap().action, None, "actions are taken once");
    web.apply(message(r#"{"type":"state","tab":2,"streaming":false,"event":"interrupt"}"#), &limits, t0);
    web.apply(message(r#"{"type":"state","tab":1,"streaming":false,"event":"drink-not-real"}"#), &limits, t0);
    let s = web.snapshot(t0).unwrap();
    assert_eq!((s.running, s.action), (false, Some("interrupt")));
    web.apply(message(r#"{"type":"closed","tab":2}"#), &limits, t0);
    assert_eq!(web.snapshot(t0).unwrap().title, None, "tab 1 sent no title last time");
    assert!(web.snapshot(t0 + TAB_TIMEOUT).is_none());
}

#[test]
fn usage_from_the_page_feeds_the_shared_limits() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"state","tab":1,"usage":{"five_hour":{"utilization":7,"resets_at":"2026-12-15T22:00:00.000000+00:00"},"seven_day":null}}"#), &limits, t0);
    assert!(limits.web_fresh());
    assert_eq!(limits.latest().unwrap().five_hour.unwrap().used_percent, 7.);
    web.apply(message(r#"{"type":"state","tab":1,"usage":{"five_hour":{"utilization":9,"resets_at":"2026-12-15T22:00:01.000000+00:00"},"seven_day":null}}"#), &limits, t0);
    assert_eq!(limits.latest().unwrap().activity, 1, "1 s reset jitter is the same window");
}

#[test]
fn snapshot_reports_when_the_page_was_last_active() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    let before = unix_ms(SystemTime::now()).unwrap();
    web.apply(message(r#"{"type":"state","tab":1,"streaming":true,"event":"start"}"#), &limits, t0);
    let at = web.snapshot(t0).unwrap().active_at.unwrap();
    assert!(at >= before && at <= unix_ms(SystemTime::now()).unwrap());
    let json = serde_json::to_value(web.snapshot(t0).unwrap()).unwrap();
    assert!(json.get("activeAt").is_some());
}

fn s(n: u64) -> Duration {
    Duration::from_secs(n)
}

#[test]
fn tab_list_replaces_the_set_and_adds_new_tabs() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"state","tab":1,"title":"甲"}"#), &limits, t0);
    web.apply(message(r#"{"type":"state","tab":2,"title":"乙"}"#), &limits, t0);
    web.apply(message(r#"{"type":"tabs","tabs":[2,3]}"#), &limits, t0);
    let inner = web.0.lock().unwrap();
    let mut ids: Vec<_> = inner.tabs.keys().copied().collect();
    ids.sort();
    assert_eq!(ids, vec![2, 3], "tab 1 dropped, tab 3 added");
    assert_eq!(inner.tabs[&2].title.as_deref(), Some("乙"), "known tab keeps its state");
    assert!(inner.tabs[&3].seen.is_none() && inner.tabs[&3].touched.is_none(), "new tab starts empty");
}

#[test]
fn closing_the_last_tab_is_inactive_at_once() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"tabs","tabs":[7]}"#), &limits, t0);
    web.apply(message(r#"{"type":"state","tab":7}"#), &limits, t0);
    assert!(web.active(t0));
    web.apply(message(r#"{"type":"closed","tab":7}"#), &limits, t0);
    assert!(!web.active(t0), "no 15 s grace after the last tab closes");
    assert!(web.snapshot(t0).is_none());
}

#[test]
fn idle_background_tabs_stay_open_on_list_keepalive_alone() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"tabs","tabs":[5]}"#), &limits, t0);
    web.apply(message(r#"{"type":"state","tab":5,"title":"挂着","streaming":true,"event":"start"}"#), &limits, t0);
    // The page's script is throttled or the tab is discarded: no more state,
    // only the background's list every 30 s, for an hour.
    let mut t = t0;
    for _ in 0..120 {
        t += s(30);
        web.apply(message(r#"{"type":"tabs","tabs":[5]}"#), &limits, t);
        assert!(web.active(t));
    }
    let snap = web.snapshot(t).unwrap();
    assert_eq!(snap.title.as_deref(), Some("挂着"));
    assert!(!snap.running, "a stale 'generating' report from a frozen tab is not writing");
}

#[test]
fn silence_for_seventy_seconds_means_chrome_is_gone() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"tabs","tabs":[1]}"#), &limits, t0);
    assert!(web.active(t0 + s(69)));
    assert!(!web.active(t0 + s(70)), "Chrome closed or crashed");
    assert!(web.snapshot(t0 + s(70)).is_none());
    web.apply(message(r#"{"type":"state","tab":1}"#), &limits, t0 + s(100));
    assert!(web.active(t0 + s(100)), "a later state report counts as hearing from it");
}

#[test]
fn closing_the_followed_tab_moves_to_the_next_most_recent() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"tabs","tabs":[1,2,3]}"#), &limits, t0);
    web.apply(message(r#"{"type":"state","tab":1,"title":"最早","event":"end"}"#), &limits, t0);
    web.apply(message(r#"{"type":"state","tab":2,"title":"其次","event":"end"}"#), &limits, t0 + s(1));
    web.apply(message(r#"{"type":"state","tab":3,"title":"最新","event":"end"}"#), &limits, t0 + s(2));
    assert_eq!(web.snapshot(t0 + s(3)).unwrap().title.as_deref(), Some("最新"));
    web.apply(message(r#"{"type":"tabs","tabs":[1,2]}"#), &limits, t0 + s(4));
    assert_eq!(web.snapshot(t0 + s(4)).unwrap().title.as_deref(), Some("其次"));
    web.apply(message(r#"{"type":"closed","tab":2}"#), &limits, t0 + s(5));
    assert_eq!(web.snapshot(t0 + s(5)).unwrap().title.as_deref(), Some("最早"));
    web.apply(message(r#"{"type":"tabs","tabs":[]}"#), &limits, t0 + s(6));
    assert!(web.snapshot(t0 + s(6)).is_none(), "no tab left: follow the Code session");
    assert!(!web.active(t0 + s(6)));
}

#[test]
fn a_tab_known_only_from_the_list_never_outranks_a_reporting_one() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"state","tab":1,"title":"在用"}"#), &limits, t0);
    web.apply(message(r#"{"type":"tabs","tabs":[1,9]}"#), &limits, t0 + s(1));
    assert_eq!(web.snapshot(t0 + s(1)).unwrap().title.as_deref(), Some("在用"));
}

#[test]
fn without_a_tab_list_the_old_heartbeat_rule_applies() {
    let web = Web::default();
    let limits = Limits::default();
    let t0 = Instant::now();
    web.apply(message(r#"{"type":"state","tab":1,"title":"旧扩展"}"#), &limits, t0);
    assert!(web.active(t0 + s(14)));
    assert!(!web.active(t0 + s(15)), "heartbeat stopped for 15 s");
    web.apply(message(r#"{"type":"state","tab":1}"#), &limits, t0 + s(20));
    web.apply(message(r#"{"type":"closed","tab":1}"#), &limits, t0 + s(20));
    assert!(!web.active(t0 + s(20)));
}
