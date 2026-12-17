#![windows_subsystem = "windows"]

mod autostart;
mod claude;
mod codex;
mod dialogues;
mod drag;
mod fullscreen;
mod instance;
mod presence;
mod relogin;
mod tray;
mod visibility;
mod web;
use std::sync::atomic::{AtomicBool, Ordering};
use std::{sync::Mutex, thread, time::Duration};
use tauri::{Manager, WebviewWindow};

static VERIFIED_CURSOR_RECOVERY: AtomicBool = AtomicBool::new(false);
// Hide while no Claude interface is open (see claude::claude_window_visible).
static CLAUDE_ONLY: AtomicBool = AtomicBool::new(false);
// Self-check only: stands in for "a Claude window is open" so --verify can
// exercise waking from sleep without a real Claude.
static VERIFY_CLAUDE_OPEN: AtomicBool = AtomicBool::new(false);

// The union of every Claude interface: a Claude Desktop window, any claude.ai
// tab the extension lists (idle, in the background or discarded included),
// or a Claude Code transcript written just now.
fn claude_interface_open(test: bool, page: &web::Web) -> bool {
    if test {
        return VERIFY_CLAUDE_OPEN.load(Ordering::Relaxed);
    }
    claude::claude_window_visible()
        || page.active(std::time::Instant::now())
        || claude::cli_recent(std::time::SystemTime::now())
}

// 「刷新登录」: only ever started by a click in the panel.
#[tauri::command]
async fn refresh_login(limits: tauri::State<'_, claude::Limits>) -> Result<(), String> {
    let limits = limits.inner().clone();
    tauri::async_runtime::spawn_blocking(move || relogin::refresh(&limits))
        .await
        .map_err(|_| relogin::RELOGIN.to_owned())?
        .map_err(str::to_owned)
}

// 「休眠」: hide and pause, keep the process and tray icon; wake when Claude opens.
#[tauri::command]
fn doze(window: WebviewWindow) -> bool {
    tray::send(&window, tray::Action::Sleep)
}

#[tauri::command]
fn verify_doze(window: WebviewWindow) {
    if !verifying() {
        return;
    }
    thread::spawn(move || {
        VERIFY_CLAUDE_OPEN.store(false, Ordering::Relaxed);
        if !tray::send(&window, tray::Action::Sleep) {
            return;
        }
        // "Closed" only counts after 5 s of probes (every 2 s); wait it out,
        // then open Claude.
        thread::sleep(Duration::from_millis(7500));
        let asleep = !window.is_visible().unwrap_or(true) && tray::registered(&window);
        VERIFY_CLAUDE_OPEN.store(true, Ordering::Relaxed);
        let mut awake = false;
        for _ in 0..200 {
            if window.is_visible().unwrap_or(false) {
                awake = true;
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        VERIFY_CLAUDE_OPEN.store(false, Ordering::Relaxed);
        if asleep && awake {
            let _ = window.eval("window.dispatchEvent(new Event('fam-verified-awake'))");
        }
    });
}

#[tauri::command]
fn claude_context(tokens: Option<u64>) {
    claude::set_context(tokens);
}

#[tauri::command]
fn claude_only(enabled: bool) {
    CLAUDE_ONLY.store(enabled && !verifying(), Ordering::Relaxed);
}

fn verifying() -> bool {
    std::env::args().any(|s| s == "--verify")
}

type Sample = (
    Option<codex::Snapshot>,
    Option<presence::Snapshot>,
    Option<claude::Snapshot>,
    Option<claude::LimitState>,
    Option<web::Snapshot>,
);

#[tauri::command]
async fn sample(
    monitor: tauri::State<'_, Mutex<codex::Monitor>>,
    feed: tauri::State<'_, presence::Feed>,
    claude: tauri::State<'_, Mutex<claude::Monitor>>,
    limits: tauri::State<'_, claude::Limits>,
    web: tauri::State<'_, web::Web>,
) -> Result<Sample, ()> {
    // All summaries stay visible. The frontend selects only one action stream.
    let codex = monitor.lock().map_err(|_| ())?.poll();
    let session = claude.lock().map_err(|_| ())?.poll();
    let limits = limits.latest();
    // claude.ai shows no context size; the 5-hour window sets her mood there.
    let page = web.snapshot(std::time::Instant::now()).map(|mut page| {
        page.used = limits.as_ref().and_then(|l| l.five_hour_percent());
        page.capacity = page.used.map(|_| 100);
        page
    });
    Ok((codex, feed.latest(), session, limits, page))
}

#[tauri::command]
fn topmost(window: WebviewWindow, enabled: bool) -> tauri::Result<bool> {
    window.set_always_on_top(enabled)?;
    window.is_always_on_top()
}

#[tauri::command]
fn verify_sleep(window: WebviewWindow) {
    if verifying() {
        thread::spawn(move || {
            if !tray::test_toggle(&window) {
                return;
            }
            thread::sleep(Duration::from_millis(500));
            let hidden = !window.is_visible().unwrap_or(true) && tray::registered(&window);
            // Exercise the same wake signal as a second launch, not another toggle.
            if !matches!(instance::Instance::start(true), Ok(None)) {
                return;
            }
            for _ in 0..50 {
                if window.is_visible().unwrap_or(false) {
                    break;
                }
                thread::sleep(Duration::from_millis(20));
            }
            if hidden && window.is_visible().unwrap_or(false) {
                let _ = window.eval("window.dispatchEvent(new Event('fam-verified-visible'))");
            }
        });
    }
}

#[tauri::command]
fn drag(window: WebviewWindow) -> tauri::Result<()> {
    let target = window.clone();
    window.run_on_main_thread(move || {
        if let Ok(hwnd) = target.hwnd() {
            drag::begin(hwnd.0);
        }
    })
}

// Pin the route to the work area of the monitor where the click occurred.
// The window and its asymmetric menu reserve both slide, without a resize.
#[tauri::command]
fn scoot_path(
    window: WebviewWindow,
    offset: f64,
) -> tauri::Result<Option<(i32, i32, i32, f64, bool)>> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok(None);
    };
    let area = monitor.work_area();
    let origin = window.outer_position()?;
    let size = window.outer_size()?;
    let scale = window.scale_factor()?;
    let left = area.position.x;
    let span = area.size.width.saturating_sub(size.width) as i32;
    let margin = 10.min(span / 2);
    let to_right = origin.x + ((offset * scale).round() as i32) < left + span / 2;
    let target = left + if to_right { span - margin } else { margin };
    Ok(Some((origin.x, origin.y, target, scale, to_right)))
}

#[tauri::command]
fn scoot_frame(
    window: WebviewWindow,
    state: tauri::State<'_, Mutex<Vec<Region>>>,
    x: i32,
    y: i32,
    bounds: [f64; 4],
) -> tauri::Result<()> {
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    // Keep the existing hit mask instead of resending thousands of pixels per frame.
    if let Some(pet) = state.lock().unwrap().first_mut() {
        [pet.x, pet.y, pet.width, pet.height] = bounds;
    }
    Ok(())
}

// Reserve a transparent strip on the side facing the screen interior. Opening
// the editor never touches native bounds or moves the pet.
#[tauri::command]
fn arrange(
    window: WebviewWindow,
    width: u32,
    height: u32,
    offset: f64,
    reset: bool,
    snap: f64,
) -> tauri::Result<(f64, bool)> {
    let Some(monitor) = window.current_monitor()? else {
        return Ok((0., false));
    };
    let area = monitor.work_area();
    let scale = window.scale_factor()?;
    let origin = window.outer_position()?;
    let old = window.outer_size()?;
    let left = area.position.x;
    let top = area.position.y;
    let right = left + area.size.width as i32;
    let bottom = top + area.size.height as i32;
    let cx = origin.x + old.width as i32 / 2 + (offset * scale).round() as i32;
    let foot = origin.y + old.height as i32;
    let on_right = reset || cx >= (left + right) / 2;
    let w = ((width.clamp(360, 960) as f64 * scale).round() as u32).min(area.size.width);
    let inset = ((w as f64 / scale - (width as f64 - 330.)) / 2.).clamp(0., 165.);
    let shift = if on_right { inset } else { -inset };
    let h = ((height.clamp(430, 900) as f64 * scale).round() as u32).min(area.size.height);
    let xmax = right - w as i32;
    let ymax = bottom - h as i32;
    let gap = (snap.clamp(0., 200.) * 0.18 * scale).round() as i32;
    let place = |value: i32, min: i32, max: i32| {
        if reset {
            (max - 10).max(min)
        } else if value - min < gap {
            min
        } else if max - value < gap {
            max
        } else {
            value.clamp(min, max)
        }
    };
    let x = place(
        cx - w as i32 / 2 - (shift * scale).round() as i32,
        left,
        xmax,
    );
    let y = place(foot - h as i32, top, ymax);
    if old.width != w || old.height != h {
        window.set_size(tauri::PhysicalSize::new(w, h))?;
    }
    window.set_position(tauri::PhysicalPosition::new(x, y))?;
    Ok((shift, on_right))
}

#[tauri::command]
fn open_release() -> Result<(), String> {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            windows_sys::w!("open"),
            windows_sys::w!("https://github.com/Danksteven117/dsh-fam-pet-claude-ver/releases/latest"),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if result as isize <= 32 {
        return Err("无法打开浏览器".into());
    }
    Ok(())
}

#[tauri::command]
fn quit(window: WebviewWindow) -> tauri::Result<()> {
    window.close()
}

#[tauri::command]
fn report(window: WebviewWindow, mut result: serde_json::Value) {
    if !verifying() {
        return;
    }
    result["tray"] = tray::registered(&window).into();
    result["cursorRecovered"] = VERIFIED_CURSOR_RECOVERY.load(Ordering::Relaxed).into();
    if result["tray"] != true || result["cursorRecovered"] != true {
        result["ok"] = false.into();
    }
    println!("WEBVIEW_TEST {result}");
    if result["ok"] == true {
        let _ = window.close();
    } else {
        window.app_handle().exit(1);
    }
}

#[derive(serde::Deserialize, Default)]
struct Region {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    mask: Vec<u8>,
}
impl Region {
    fn hit(&self, x: f64, y: f64) -> bool {
        let col = ((x - self.x) / self.width * 64.).floor();
        let row = ((y - self.y) / self.height * 52.).floor();
        if !(0.0..64.).contains(&col) || !(0.0..52.).contains(&row) {
            return false;
        }
        self.mask.is_empty() || self.mask.get(row as usize * 64 + col as usize) == Some(&1)
    }
}

#[tauri::command]
fn regions(state: tauri::State<'_, Mutex<Vec<Region>>>, areas: Vec<Region>) {
    *state.lock().unwrap() = areas;
}

// An ignored WebView receives no mousemove. Poll outside it to restore hit testing.
fn follow_cursor(window: WebviewWindow, controls: tray::Controls) {
    let instance = window.state::<instance::Instance>();
    let page = window.state::<web::Web>().inner().clone();
    let mut ignored = Some(true);
    let test = verifying();
    let mut simulate_unavailable = test;
    let start = std::time::Instant::now();
    let mut suspended = false;
    let mut shown = visibility::Visibility::default();
    let mut fullscreen = false;
    let mut pending = None;
    let mut checked = None;
    let mut probed: Option<std::time::Instant> = None;
    let mut labelled_away = false;
    loop {
        // A locked desktop can reject cursor queries for minutes. Slow down
        // until they succeed, but still handle tray commands and wake signals.
        let delay = Duration::from_millis(if suspended {
            400
        } else if ignored.is_none() {
            250
        } else {
            33
        });
        let action = match controls.actions.recv_timeout(delay) {
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) if instance.take_wake() => {
                Ok(tray::Action::Show)
            }
            other => other,
        };
        match action {
            Ok(action) => {
                let command = match action {
                    tray::Action::Toggle => visibility::Command::Toggle,
                    tray::Action::Show => visibility::Command::Show,
                    tray::Action::Sleep => visibility::Command::Sleep,
                    tray::Action::Settings | tray::Action::Updates | tray::Action::Home => {
                        visibility::Command::Open
                    }
                };
                pending = shown.command(command).then_some(action);
                if command == visibility::Command::Sleep {
                    // Probe right away so the closed → open edge has a baseline.
                    probed = None;
                }
                checked = None;
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
        }
        if !test
            && !shown.away()
            && checked.is_none_or(|t: std::time::Instant| t.elapsed() >= Duration::from_millis(350))
        {
            checked = Some(std::time::Instant::now());
            // A transient monitor error must not terminate the input worker.
            if let Ok(covered) = fullscreen::covered(&window) {
                fullscreen = covered;
            }
        }
        let claude_only = CLAUDE_ONLY.load(Ordering::Relaxed);
        if shown.needs_probe(claude_only) {
            if probed.is_none_or(|t| t.elapsed() >= Duration::from_secs(2)) {
                probed = Some(std::time::Instant::now());
                shown.probe(claude_interface_open(test, &page), std::time::Instant::now());
            }
        } else {
            shown.unprobed();
        }
        if shown.away() != labelled_away {
            labelled_away = shown.away();
            let _ = controls
                .toggle
                .set_text(if labelled_away { "显示醺儿" } else { "隐藏醺儿" });
        }
        // Leaving fullscreen must not undo an explicit hide or sleep.
        let pause = shown.paused(fullscreen, claude_only);
        if pause != suspended && fullscreen::suspend(&window, pause).is_ok() {
            suspended = pause;
        }
        if suspended {
            continue;
        }
        if let Some(action) = pending.take() {
            if !test {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            match action {
                tray::Action::Settings => {
                    let _ = window.eval("window.dispatchEvent(new Event('fam-settings'))");
                }
                tray::Action::Updates => {
                    let _ = window.eval("window.dispatchEvent(new Event('fam-updates'))");
                }
                tray::Action::Home => {
                    let _ = window.eval("window.dispatchEvent(new Event('fam-home'))");
                }
                tray::Action::Toggle | tray::Action::Show | tray::Action::Sleep => {}
            }
        }
        let sample = if std::mem::take(&mut simulate_unavailable) {
            None
        } else {
            window
                .cursor_position()
                .ok()
                .zip(window.inner_position().ok())
                .zip(window.scale_factor().ok())
        };
        let Some(((cursor, origin), scale)) = sample else {
            // Keep the last native style. Reapply the desired style on recovery.
            ignored = None;
            continue;
        };
        // Exercise the native hit switch without moving the user's mouse.
        let (x, y) = if test {
            if (1..3).contains(&start.elapsed().as_secs()) {
                (510., 552.)
            } else {
                (5., 5.)
            }
        } else {
            (
                (cursor.x - origin.x as f64) / scale,
                (cursor.y - origin.y as f64) / scale,
            )
        };
        let areas = window.state::<Mutex<Vec<Region>>>();
        let next = !areas.lock().unwrap().iter().any(|area| area.hit(x, y));
        if Some(next) != ignored {
            ignored = window.set_ignore_cursor_events(next).ok().map(|_| next);
        } else if test && !next {
            use windows_sys::Win32::UI::WindowsAndMessaging::{
                GetWindowLongW, GWL_EXSTYLE, WS_EX_TRANSPARENT,
            };
            if let Ok(hwnd) = window.hwnd() {
                let style = unsafe { GetWindowLongW(hwnd.0, GWL_EXSTYLE) } as u32;
                if style != 0 && style & WS_EX_TRANSPARENT == 0 {
                    VERIFIED_CURSOR_RECOVERY.store(true, Ordering::Relaxed);
                }
            }
        }
    }
}

#[tauri::command]
fn ready(window: WebviewWindow) -> tauri::Result<bool> {
    let controls = tray::install(&window)?;
    window.set_ignore_cursor_events(true)?;
    window.show()?;
    if !verifying() {
        if !tray::registered(&window) {
            let _ = window.eval("window.dispatchEvent(new Event('fam-tray-unavailable'))");
        }
        let feed = window.state::<presence::Feed>().inner().clone();
        thread::spawn(move || presence::serve(feed));
        let limits = window.state::<claude::Limits>().inner().clone();
        let shared = limits.clone();
        thread::spawn(move || claude::watch_limits(limits));
        let page = window.state::<web::Web>().inner().clone();
        thread::spawn(move || web::serve(page, shared));
    }
    thread::spawn(move || follow_cursor(window, controls));
    Ok(verifying())
}

fn main() -> std::io::Result<()> {
    let Some(instance) = instance::Instance::start(verifying())? else {
        return Ok(());
    };
    tauri::Builder::default()
        .manage(instance)
        .manage(Mutex::new(codex::Monitor::new()))
        .manage(Mutex::new(claude::Monitor::new()))
        .manage(claude::Limits::default())
        .manage(web::Web::default())
        .manage(Mutex::new(Vec::<Region>::new()))
        .manage(presence::Feed::default())
        .setup(|app| {
            let data = std::env::current_exe()?.with_file_name("FemmeSoule.WebView2");
            let win = tauri::WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
                .data_directory(data)
                .build()?;
            tray::prepare(&win)?;
            if let Some(monitor) = win.primary_monitor()? {
                let area = monitor.work_area();
                let size = win.outer_size()?;
                win.set_position(tauri::PhysicalPosition::new(
                    area.position.x + (area.size.width.saturating_sub(size.width + 10)) as i32,
                    area.position.y + (area.size.height.saturating_sub(size.height + 10)) as i32,
                ))?;
            }
            if verifying() {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(50));
                    eprintln!("WebView2 verification timed out");
                    handle.exit(2);
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_release,
            claude_only,
            claude_context,
            doze,
            verify_doze,
            refresh_login,
            autostart::autostart_get,
            autostart::autostart_set,
            dialogues::read_lines,
            dialogues::write_lines,
            sample,
            ready,
            regions,
            drag,
            arrange,
            scoot_path,
            scoot_frame,
            quit,
            report,
            topmost,
            verify_sleep
        ])
        .run(tauri::generate_context!())
        .expect("Cannot start WebView2");
    Ok(())
}
