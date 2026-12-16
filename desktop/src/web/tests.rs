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
