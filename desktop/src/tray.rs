use std::sync::mpsc::{channel, Receiver, Sender};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WebviewWindow,
};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{
            GetWindowLongW, SetWindowLongW, GWL_EXSTYLE, STYLESTRUCT, WM_NCDESTROY,
            WM_STYLECHANGING, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
        },
    },
};

const ID: &str = "femme-soule";
const TITLE: &str = "梵·醺儿";

fn tool_style(style: u32) -> u32 {
    (style & !WS_EX_APPWINDOW) | WS_EX_TOOLWINDOW
}

// Tao rewrites the full extended style when toggling click-through or topmost.
// Keep the shell flags stable before Windows sees each change.
unsafe extern "system" fn keep_tool_style(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    id: usize,
    _: usize,
) -> LRESULT {
    if msg == WM_STYLECHANGING && wp as i32 == GWL_EXSTYLE && lp != 0 {
        // WM_STYLECHANGING supplies a writable STYLESTRUCT for this call only.
        let style = &mut *(lp as *mut STYLESTRUCT);
        style.styleNew = tool_style(style.styleNew);
    } else if msg == WM_NCDESTROY {
        RemoveWindowSubclass(hwnd, Some(keep_tool_style), id);
    }
    DefSubclassProc(hwnd, msg, wp, lp)
}

pub fn prepare(window: &WebviewWindow) -> tauri::Result<()> {
    let hwnd = window.hwnd()?.0;
    // Called on the owner thread during setup, before the first show().
    unsafe {
        if SetWindowSubclass(hwnd, Some(keep_tool_style), 1, 0) == 0 {
            return Err(std::io::Error::other("Cannot set desktop window style").into());
        }
        let style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        SetWindowLongW(hwnd, GWL_EXSTYLE, tool_style(style as u32) as i32);
    }
    Ok(())
}

pub fn registered(window: &WebviewWindow) -> bool {
    // On Windows, updating a tooltip requires the shell to acknowledge the icon.
    window
        .app_handle()
        .tray_by_id(ID)
        .is_some_and(|icon| icon.set_tooltip(Some(TITLE)).is_ok())
        && window.hwnd().is_ok_and(|hwnd| {
            let style = unsafe { GetWindowLongW(hwnd.0, GWL_EXSTYLE) } as u32;
            style == tool_style(style)
        })
}

#[derive(Clone, Copy, PartialEq)]
pub enum Action {
    Show,
    Toggle,
    Settings,
    Updates,
    Home,
    Sleep,
}

pub struct Controls {
    pub actions: Receiver<Action>,
    pub toggle: MenuItem<tauri::Wry>,
}

pub fn install(window: &WebviewWindow) -> tauri::Result<Controls> {
    let app = window.app_handle();
    let label = window.label().to_owned();
    let icon = app
        .default_window_icon()
        .ok_or_else(|| std::io::Error::other("Missing tray icon"))?;
    let toggle = MenuItem::with_id(app, "toggle", "隐藏醺儿", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
    let updates = MenuItem::with_id(app, "updates", "检查更新", true, None::<&str>)?;
    let home = MenuItem::with_id(app, "home", "归位", true, None::<&str>)?;
    let sleep = MenuItem::with_id(app, "sleep", "休眠", true, None::<&str>)?;
    let exit = MenuItem::with_id(app, "exit", "退出", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[&toggle, &settings, &updates, &home, &separator, &sleep, &exit],
    )?;
    let (tx, actions) = channel();
    let click = tx.clone();
    // The panel's 「休眠」 button reaches the cursor loop through this sender.
    app.manage(tx.clone());
    TrayIconBuilder::with_id(ID)
        .tooltip(TITLE)
        .icon(icon.clone())
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(move |_, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                let _ = click.send(Action::Toggle);
            }
        })
        .on_menu_event(move |app, event| {
            let action = match event.id().as_ref() {
                "toggle" => Action::Toggle,
                "settings" => Action::Settings,
                "updates" => Action::Updates,
                "home" => Action::Home,
                "sleep" => Action::Sleep,
                "exit" => {
                    if let Some(win) = app.get_webview_window(&label) {
                        let _ = win.close();
                    }
                    return;
                }
                _ => return,
            };
            let _ = tx.send(action);
        })
        .build(app)?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
            handle.remove_tray_by_id(ID);
        }
    });
    Ok(Controls { actions, toggle })
}

pub fn send(window: &WebviewWindow, action: Action) -> bool {
    window
        .try_state::<Sender<Action>>()
        .is_some_and(|tx| tx.send(action).is_ok())
}

pub fn test_toggle(window: &WebviewWindow) -> bool {
    send(window, Action::Toggle)
}

#[test]
fn taskbar_flags_preserve_other_window_styles() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        WS_EX_LAYERED, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    };
    for extra in [0, WS_EX_TOPMOST, WS_EX_LAYERED | WS_EX_TRANSPARENT] {
        assert_eq!(
            tool_style(WS_EX_APPWINDOW | extra),
            WS_EX_TOOLWINDOW | extra
        );
    }
}
