use std::{
    io,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_ALREADY_EXISTS, WAIT_OBJECT_0},
    System::Threading::{CreateEventW, SetEvent, WaitForSingleObject},
};

// One auto-reset event per interactive Windows session. Creating it atomically
// elects the first process. A signal sent before the UI is ready stays pending.
pub struct Instance(OwnedHandle);

impl Instance {
    pub fn start(verify: bool) -> io::Result<Option<Self>> {
        let name = if verify {
            r"Local\com.ste1lifex.fam-pet.verify"
        } else {
            r"Local\com.ste1lifex.fam-pet.desktop"
        };
        Self::open(name)
    }

    fn open(name: &str) -> io::Result<Option<Self>> {
        let name: Vec<u16> = name.encode_utf16().chain([0]).collect();
        // SAFETY: the name is NUL-terminated and the returned handle is
        // non-inheritable. The OS closes it even on abnormal process exit.
        let raw = unsafe { CreateEventW(std::ptr::null(), 0, 0, name.as_ptr()) };
        let status = unsafe { GetLastError() };
        if raw.is_null() {
            return Err(io::Error::from_raw_os_error(status as i32));
        }
        let handle = unsafe { OwnedHandle::from_raw_handle(raw) };
        if status == ERROR_ALREADY_EXISTS {
            if unsafe { SetEvent(handle.as_raw_handle()) } == 0 {
                return Err(io::Error::last_os_error());
            }
            return Ok(None);
        }
        Ok(Some(Self(handle)))
    }

    pub fn take_wake(&self) -> bool {
        unsafe { WaitForSingleObject(self.0.as_raw_handle(), 0) == WAIT_OBJECT_0 }
    }
}

#[test]
fn one_owner_coalesced_wake_and_restart() {
    let name = format!(r"Local\fam-pet-test-{}", std::process::id());
    let first = Instance::open(&name).unwrap().unwrap();
    assert!(!first.take_wake());
    for _ in 0..3 {
        assert!(Instance::open(&name).unwrap().is_none());
    }
    assert!(first.take_wake());
    assert!(!first.take_wake());
    drop(first);
    assert!(Instance::open(&name).unwrap().is_some());
}
