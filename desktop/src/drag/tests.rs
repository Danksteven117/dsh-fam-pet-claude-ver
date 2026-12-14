use super::*;
use std::ptr::{null, null_mut};
use windows_sys::Win32::{
    Foundation::{LRESULT, WPARAM},
    UI::{
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE},
    },
};

// Swallow every move request without entering a move loop or sending
// WM_EXITSIZEMOVE. Never capture or move the user's cursor.
unsafe extern "system" fn reject_move(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _: usize,
    data: usize,
) -> LRESULT {
    if msg == WM_NCLBUTTONDOWN && wp == HTCAPTION as usize {
        let received = &mut *(data as *mut Vec<(i16, i16)>);
        received.push((lp as i16, (lp >> 16) as i16));
        return 0;
    }
    DefSubclassProc(hwnd, msg, wp, lp)
}

#[test]
fn interrupted_move_does_not_block_the_next_drag() {
    let mut received = Vec::<(i16, i16)>::new();
    // The message-only window and its callback live on this test thread.
    // SendMessageW is synchronous and received outlives the subclass.
    unsafe {
        let hwnd = CreateWindowExW(
            0,
            windows_sys::w!("STATIC"),
            null(),
            0,
            0,
            0,
            0,
            0,
            HWND_MESSAGE,
            null_mut(),
            null_mut(),
            null(),
        );
        assert!(!hwnd.is_null());
        let data = std::ptr::addr_of_mut!(received) as usize;
        assert_ne!(SetWindowSubclass(hwnd, Some(reject_move), 1, data), 0);
        move_window(hwnd, POINT { x: -450, y: 320 });
        move_window(hwnd, POINT { x: 125, y: -40 });
        RemoveWindowSubclass(hwnd, Some(reject_move), 1);
        DestroyWindow(hwnd);
    }
    assert_eq!(received, [(-450, 320), (125, -40)]);
}
