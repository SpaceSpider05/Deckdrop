use serde_json::Value;
use std::sync::{
    Mutex,
    atomic::{AtomicIsize, Ordering},
};
use windows::Win32::{
    Foundation::HWND,
    System::Com::*,
    UI::{Shell::*, WindowsAndMessaging::*},
};

static OWNER: AtomicIsize = AtomicIsize::new(0);
static ICON: Mutex<bool> = Mutex::new(false);
pub fn attach(hwnd: isize) {
    OWNER.store(hwnd, Ordering::Release)
}
fn owner() -> HWND {
    HWND(OWNER.load(Ordering::Acquire) as _)
}
fn icon() -> NOTIFYICONDATAW {
    NOTIFYICONDATAW {
        cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
        hWnd: owner(),
        uID: 1,
        ..Default::default()
    }
}
fn fill(buf: &mut [u16], s: &str) {
    let mut used = 0;
    for c in s.chars().filter(|c| !c.is_control()) {
        if used + c.len_utf16() >= buf.len() {
            break;
        }
        used += c.encode_utf16(&mut buf[used..]).len();
    }
}
pub fn notify(data: &Value) -> bool {
    let mut n = icon();
    if n.hWnd.0.is_null() {
        return false;
    }
    let title = match data["kind"].as_str() {
        Some("update") => "Deckdrop update available",
        Some("download") => "Deckdrop · Download complete",
        _ => return false,
    };
    fill(&mut n.szTip, "Deckdrop");
    fill(&mut n.szInfoTitle, title);
    fill(&mut n.szInfo, data["message"].as_str().unwrap_or_default());
    // The window owns its icon. Windows retains a copy for the notification area.
    unsafe {
        n.hIcon = HICON(
            SendMessageW(
                n.hWnd,
                WM_GETICON,
                Some(windows::Win32::Foundation::WPARAM(1)),
                None,
            )
            .0 as _,
        );
        if n.hIcon.0.is_null() {
            n.hIcon = LoadIconW(None, IDI_INFORMATION).unwrap_or_default()
        }
        let mut shown = ICON.lock().unwrap();
        if owner() != n.hWnd {
            return false;
        }
        n.uFlags = NIF_ICON | NIF_TIP | NIF_INFO;
        n.dwInfoFlags = NIIF_INFO | NIIF_NOSOUND;
        if *shown && Shell_NotifyIconW(NIM_MODIFY, &n).as_bool() {
            return true;
        }
        *shown = Shell_NotifyIconW(NIM_ADD, &n).as_bool();
        *shown
    }
}
pub fn detach() {
    let mut shown = ICON.lock().unwrap();
    if *shown {
        unsafe {
            let _ = Shell_NotifyIconW(NIM_DELETE, &icon());
        }
        *shown = false
    }
    attach(0)
}
pub fn choose() -> Result<Option<String>, Box<dyn std::error::Error>> {
    // Picker requests run on their own IPC worker thread.
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let result = choose_initialized();
        CoUninitialize();
        result
    }
}
fn choose_initialized() -> Result<Option<String>, Box<dyn std::error::Error>> {
    unsafe {
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        dialog.SetOptions(
            dialog.GetOptions()?
                | FOS_PICKFOLDERS
                | FOS_FORCEFILESYSTEM
                | FOS_PATHMUSTEXIST
                | FOS_DONTADDTORECENT,
        )?;
        dialog.SetTitle(windows::core::w!(
            "Choose a download folder or create a new one"
        ))?;
        if let Err(e) = dialog.Show(Some(owner())) {
            if e.code().0 as u32 == 0x800704c7 {
                return Ok(None);
            }
            return Err(e.into());
        }
        let raw = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = raw.to_string();
        CoTaskMemFree(Some(raw.0.cast()));
        Ok(Some(path?))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notification_preserves_unicode_boundaries() {
        let mut buf = [0u16; 5];
        fill(&mut buf, "a🎧🎧");
        assert_eq!(String::from_utf16(&buf[..3]).unwrap(), "a🎧");
        assert_eq!(buf[3], 0);
    }
}
