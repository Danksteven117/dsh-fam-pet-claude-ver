use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, POINT},
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, ReleaseCapture, VK_LBUTTON, VK_RBUTTON},
        WindowsAndMessaging::{
            GetCursorPos, GetSystemMetrics, SendMessageW, HTCAPTION, SM_SWAPBUTTON,
            WM_NCLBUTTONDOWN,
        },
    },
};

// Called on the window thread. The WebView may already have lost the press
// while stopping a scoot or waiting for IPC. Never start a stale drag.
pub fn begin(hwnd: HWND) {
    let mut pos = POINT::default();
    unsafe {
        let primary = if GetSystemMetrics(SM_SWAPBUTTON) == 0 {
            VK_LBUTTON
        } else {
            VK_RBUTTON
        };
        if GetCursorPos(&mut pos) == 0 || GetAsyncKeyState(primary.into()) >= 0 {
            return;
        }
        ReleaseCapture();
    }
    move_window(hwnd, pos);
}

// Tao's start_dragging latches a flag until WM_EXITSIZEMOVE. Windows can
// decline a move without ever sending that message. Ask Windows directly,
// with signed screen coordinates, so each new press is independent.
fn move_window(hwnd: HWND, pos: POINT) {
    let coords = (pos.x as u16 as u32) | ((pos.y as u16 as u32) << 16);
    unsafe {
        SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTCAPTION as usize, coords as LPARAM);
    }
}

#[cfg(test)]
mod tests;
