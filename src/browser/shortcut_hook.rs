//! The WebView2 accelerator hook: browser shortcuts pressed while a page has focus.

#![cfg(windows)]

use super::shortcuts::browser_shortcut;
use super::*;

const VK_SHIFT: i32 = 0x10;
const VK_CONTROL: i32 = 0x11;
const VK_MENU: i32 = 0x12;
const VK_LMENU: i32 = 0xA4;
const VK_RMENU: i32 = 0xA5;
const VK_Z: u32 = 0x5A;
/// Bit 30 of a key event's lParam: the key was already down, so the event is an auto-repeat.
const PREVIOUS_KEY_DOWN: i32 = 1 << 30;

fn key_held(virtual_key: i32) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    unsafe { GetAsyncKeyState(virtual_key) < 0 }
}

fn alt_held() -> bool {
    key_held(VK_MENU) || key_held(VK_LMENU) || key_held(VK_RMENU)
}

/// Alt drives the DevTools Lens: pressing it starts aiming, releasing the last Alt stops.
fn aim_devtools_with_alt(
    proxy: &EventLoopProxy<UserEvent>,
    tab: &str,
    key_down: bool,
    key_up: bool,
    key_event_lparam: i32,
) {
    let active = if key_down && key_event_lparam & PREVIOUS_KEY_DOWN == 0 {
        true
    } else if key_up && !alt_held() {
        false
    } else {
        return;
    };
    let _ = proxy.send_event(UserEvent::DevToolsAim {
        tab: tab.to_string(),
        active,
    });
}

/// Ctrl+Z from a page, right after something undoable: offered as undo. The key is not consumed,
/// so a text field keeps its own undo.
fn offer_soft_undo(
    proxy: &EventLoopProxy<UserEvent>,
    tab: &str,
    virtual_key: u32,
    key_event_lparam: i32,
) {
    let offered = virtual_key == VK_Z
        && key_held(VK_CONTROL)
        && !key_held(VK_MENU)
        && !key_held(VK_SHIFT)
        && !tab.is_empty()
        && key_event_lparam & PREVIOUS_KEY_DOWN == 0
        && super::undo::undo_window_open();
    if offered {
        let _ = proxy.send_event(UserEvent::Shortcut {
            tab: String::new(),
            command: "undo_soft".to_string(),
        });
    }
}

#[cfg(windows)]
pub(super) fn register_browser_shortcuts(
    webview: &WebView,
    proxy: EventLoopProxy<UserEvent>,
    tab: String,
) {
    use webview2_com::{AcceleratorKeyPressedEventHandler, Microsoft::Web::WebView2::Win32::*};

    unsafe {
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN;
            args.KeyEventKind(&mut kind)?;
            let key_down = kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN
                || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN;
            let key_up = kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_UP
                || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_UP;
            if !key_down && !key_up {
                return Ok(());
            }

            let mut key_event_lparam = 0;
            args.KeyEventLParam(&mut key_event_lparam)?;
            let mut virtual_key = 0;
            args.VirtualKey(&mut virtual_key)?;
            if matches!(virtual_key as i32, VK_MENU | VK_LMENU | VK_RMENU) {
                aim_devtools_with_alt(&proxy, &tab, key_down, key_up, key_event_lparam);
            }
            if !key_down {
                return Ok(());
            }
            let command = browser_shortcut(
                virtual_key,
                key_held(VK_CONTROL),
                key_held(VK_MENU),
                key_held(VK_SHIFT),
            );
            if command.is_none() {
                offer_soft_undo(&proxy, &tab, virtual_key, key_event_lparam);
            }
            if let Some(command) = command {
                args.SetHandled(true)?;
                // Auto-repeat is ignored, but WebView2's default action was already suppressed above.
                if key_event_lparam & PREVIOUS_KEY_DOWN != 0 {
                    return Ok(());
                }
                let _ = proxy.send_event(UserEvent::Shortcut {
                    tab: tab.clone(),
                    command: command.to_string(),
                });
            }
            Ok(())
        }));
        let mut token = 0;
        if let Err(error) = webview
            .controller()
            .add_AcceleratorKeyPressed(&handler, &mut token)
        {
            log::warn!("registering WebView2 keyboard shortcuts failed: {error}");
        }
    }
}
