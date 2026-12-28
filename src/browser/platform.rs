//! Thin wrappers over WebView2 / Win32. On other platforms they are no-ops.

use super::*;

#[cfg(windows)]
pub(super) fn apply_webview_bounds(wv: &WebView, bounds: Rect, scale: f64) -> Result<()> {
    use windows::Win32::{
        Foundation::{HWND, RECT},
        UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER},
    };

    wv.set_bounds(bounds)?;
    let position = bounds.position.to_physical(scale);
    let size = bounds.size.to_physical::<i32>(scale);
    let mut hwnd = HWND::default();
    unsafe {
        wv.controller().ParentWindow(&mut hwnd)?;
        if hwnd.0.is_null() {
            anyhow::bail!("WebView2 child window handle is null");
        }
        SetWindowPos(
            hwnd,
            None,
            position.x,
            position.y,
            size.width,
            size.height,
            SWP_NOACTIVATE | SWP_NOZORDER,
        )?;
        // Also set the controller's bounds now, so the renderer's viewport follows the window at once.
        wv.controller().SetBounds(RECT {
            left: 0,
            top: 0,
            right: size.width,
            bottom: size.height,
        })?;
        wv.controller().NotifyParentWindowPositionChanged()?;
    }
    Ok(())
}

/// Puts a WebView on top of the other views of the window, so a strip drawn over the page stays visible.
#[cfg(windows)]
pub(super) fn raise_webview(wv: &WebView) {
    use windows::Win32::{
        Foundation::HWND,
        UI::WindowsAndMessaging::{SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE},
    };
    let mut hwnd = HWND::default();
    unsafe {
        if wv.controller().ParentWindow(&mut hwnd).is_err() || hwnd.0.is_null() {
            return;
        }
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOP),
            0,
            0,
            0,
            0,
            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE,
        );
    }
}

#[cfg(not(windows))]
pub(super) fn raise_webview(_wv: &WebView) {}

#[cfg(not(windows))]
pub(super) fn apply_webview_bounds(wv: &WebView, bounds: Rect, _scale: f64) -> Result<()> {
    wv.set_bounds(bounds)?;
    Ok(())
}

/// Corner radius of a rounded WebView, in logical pixels (the window's rounded corners).
#[cfg(windows)]
const WINDOW_CORNER_RADIUS: f64 = 8.0;

#[cfg(windows)]
pub(super) fn apply_webview_radius(
    wv: &WebView,
    width: f64,
    height: f64,
    scale: f64,
    rounded: bool,
    holes: &[[f64; 4]], // [x, y, w, h] boxes cut out of the page, relative to the WebView
) {
    use windows::Win32::{
        Foundation::HWND,
        Graphics::Gdi::{
            CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, SetWindowRgn, HGDIOBJ,
            RGN_DIFF,
        },
    };

    let mut hwnd = HWND::default();
    unsafe {
        if wv.controller().ParentWindow(&mut hwnd).is_err() || hwnd.0.is_null() {
            return;
        }
        if !rounded && holes.is_empty() {
            let _ = SetWindowRgn(hwnd, None, true);
            return;
        }
        let w = (width * scale).round().max(1.0) as i32;
        let h = (height * scale).round().max(1.0) as i32;
        let rad = (WINDOW_CORNER_RADIUS * scale).round().max(1.0) as i32;
        let region = if rounded {
            CreateRoundRectRgn(0, 0, w, h, rad * 2, rad * 2)
        } else {
            CreateRectRgn(0, 0, w, h)
        };
        if region.0.is_null() {
            return;
        }
        for &[hx, hy, hw, hh] in holes {
            let l = (hx * scale).round() as i32;
            let t = (hy * scale).round() as i32;
            let r = ((hx + hw) * scale).round() as i32;
            let b = ((hy + hh) * scale).round() as i32;
            if r > 0 && l < w {
                let cut = CreateRoundRectRgn(l, t, r, b, rad * 2, rad * 2);
                if !cut.0.is_null() {
                    let _ = CombineRgn(Some(region), Some(region), Some(cut), RGN_DIFF);
                    let _ = DeleteObject(HGDIOBJ(cut.0));
                }
            }
        }
        if SetWindowRgn(hwnd, Some(region), true) == 0 {
            let _ = DeleteObject(HGDIOBJ(region.0));
        }
    }
}

/// Reads a string WebView2 allocated for us, then frees it. `value` must not be null.
#[cfg(windows)]
pub(super) fn take_com_string(value: windows::core::PWSTR) -> Option<String> {
    use windows::Win32::System::Com::CoTaskMemFree;
    let text = unsafe { value.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(value.0 as *const std::ffi::c_void)) };
    text
}

pub(super) fn rect_parts(r: Rect, scale: f64) -> (f64, f64, f64, f64) {
    let p = r.position.to_logical::<f64>(scale);
    let s = r.size.to_logical::<f64>(scale);
    (p.x, p.y, s.width, s.height)
}

/// Asks WebView2 to trim (LOW) or restore (NORMAL) the memory it keeps for this page. Hidden tabs get
/// LOW so the engine drops caches now. Best effort: runtimes that predate the API ignore it.
#[cfg(windows)]
pub(super) fn set_memory_level(wv: &WebView, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows::core::Interface;

    unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else {
            return;
        };
        let Ok(core19) = core.cast::<ICoreWebView2_19>() else {
            return;
        };
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = core19.SetMemoryUsageTargetLevel(level);
    }
}

#[cfg(not(windows))]
pub(super) fn set_memory_level(_wv: &WebView, _low: bool) {}

/// True while the page is producing sound; such tabs are never put to sleep.
#[cfg(windows)]
pub(super) fn is_playing_audio(wv: &WebView) -> bool {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
    use windows::core::{Interface, BOOL};

    unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else {
            return false;
        };
        let Ok(core8) = core.cast::<ICoreWebView2_8>() else {
            return false;
        };
        let mut playing = BOOL::default();
        core8.IsDocumentPlayingAudio(&mut playing).is_ok() && playing.as_bool()
    }
}

#[cfg(not(windows))]
pub(super) fn is_playing_audio(_wv: &WebView) -> bool {
    false
}

#[cfg(windows)]
const VK_CONTROL: i32 = 0x11;
#[cfg(windows)]
const VK_MBUTTON: i32 = 0x04;

/// Ctrl or the middle mouse button is held: a link opened now belongs in a background tab.
#[cfg(windows)]
pub(super) fn background_click_modifier() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    unsafe { GetAsyncKeyState(VK_CONTROL) < 0 || GetAsyncKeyState(VK_MBUTTON) < 0 }
}

#[cfg(not(windows))]
pub(super) fn background_click_modifier() -> bool {
    false
}

#[cfg(windows)]
pub(super) fn ctrl_held() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    unsafe { GetAsyncKeyState(VK_CONTROL) < 0 }
}

/// Off Windows the switcher closes on the sidebar's key release alone, so Ctrl counts as held.
#[cfg(not(windows))]
pub(super) fn ctrl_held() -> bool {
    true
}

/// Runs a helper program without flashing a console window. Failures are only logged.
fn spawn_quietly(program: &str, args: &[&std::ffi::OsStr]) {
    let mut command = std::process::Command::new(program);
    command.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    match command.spawn() {
        // Reaped on a short-lived thread so no zombie process is left behind.
        Ok(mut child) => {
            std::thread::spawn(move || {
                let _ = child.wait();
            });
        }
        Err(error) => log::warn!("could not start {program}: {error}"),
    }
}

/// Opens a file with the program the system associates with it.
pub(super) fn open_with_default_app(path: &Path) {
    #[cfg(windows)]
    spawn_quietly(
        "rundll32.exe",
        &["url.dll,FileProtocolHandler".as_ref(), path.as_os_str()],
    );
    #[cfg(target_os = "macos")]
    spawn_quietly("open", &[path.as_os_str()]);
    #[cfg(all(not(windows), not(target_os = "macos")))]
    spawn_quietly("xdg-open", &[path.as_os_str()]);
}

/// Shows a file selected in the system file manager (its folder, where it cannot select).
pub(super) fn reveal_in_file_manager(path: &Path) {
    #[cfg(windows)]
    spawn_quietly("explorer.exe", &["/select,".as_ref(), path.as_os_str()]);
    #[cfg(target_os = "macos")]
    spawn_quietly("open", &["-R".as_ref(), path.as_os_str()]);
    #[cfg(all(not(windows), not(target_os = "macos")))]
    spawn_quietly("xdg-open", &[path.parent().unwrap_or(path).as_os_str()]);
}

/// Whether the browser window is the one the user works in. Focus moving between its own views keeps
/// it in front, so a focus loss is checked against the system's foreground window.
#[cfg(windows)]
pub(super) fn main_window_in_front(window: &Window) -> bool {
    use tao::platform::windows::WindowExtWindows;
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    unsafe { GetForegroundWindow().0 as isize == window.hwnd() }
}

#[cfg(not(windows))]
pub(super) fn main_window_in_front(_window: &Window) -> bool {
    false
}
