// Launch at sign-in through the per-user Run key. No service, no admin rights.
// The value always points at the running exe, so moving the folder and toggling
// again repairs a stale entry.
use windows_sys::Win32::{
    Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS},
    System::Registry::{
        RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ,
        RRF_RT_REG_SZ,
    },
};

const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "FemmeSoule";

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn command() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(format!("\"{}\"", exe.display()))
}

#[tauri::command]
pub fn autostart_get() -> bool {
    let (key, name) = (wide(KEY), wide(NAME));
    let mut buf = [0u16; 1024];
    let mut size = (buf.len() * 2) as u32;
    // SAFETY: the buffers outlive the call and size is the buffer length in bytes.
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if status != ERROR_SUCCESS {
        return false;
    }
    let len = (size as usize / 2).saturating_sub(1).min(buf.len());
    let value = String::from_utf16_lossy(&buf[..len]);
    // Only an entry for this exe counts; an old copy elsewhere is shown as off.
    command().is_ok_and(|c| value.trim().eq_ignore_ascii_case(&c))
}

#[tauri::command]
pub fn autostart_set(enabled: bool) -> Result<bool, String> {
    let (key, name) = (wide(KEY), wide(NAME));
    // SAFETY: all strings are NUL terminated; data length includes the NUL.
    let status = unsafe {
        if enabled {
            let data = wide(&command()?);
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                key.as_ptr(),
                name.as_ptr(),
                REG_SZ,
                data.as_ptr().cast(),
                (data.len() * 2) as u32,
            )
        } else {
            match RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr()) {
                ERROR_FILE_NOT_FOUND => ERROR_SUCCESS,
                other => other,
            }
        }
    };
    if status != ERROR_SUCCESS {
        return Err(format!("注册表写入失败（{status}）"));
    }
    Ok(autostart_get())
}
