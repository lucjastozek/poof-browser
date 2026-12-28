//! Native new-window hooks: which requests become poof popups, and closing a popup when its page
//! calls `window.close()`.

use super::*;
use crate::events::PopupRequest;
use tao::window::WindowId;

/// Closes the popup when its page calls `window.close()`.
#[cfg(windows)]
pub(super) fn watch_close(webview: &WebView, proxy: &EventLoopProxy<UserEvent>, window: WindowId) {
    use webview2_com::WindowCloseRequestedEventHandler;
    let proxy = proxy.clone();
    unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        let handler = WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
            let _ = proxy.send_event(UserEvent::PopupClose { window });
            Ok(())
        }));
        let mut token = 0;
        if let Err(error) = core.add_WindowCloseRequested(&handler, &mut token) {
            log::warn!("registering popup close handler failed: {error}");
        }
    }
}

/// Off Windows nothing reports `window.close()` yet, so a popup closes through its own bar.
#[cfg(not(windows))]
pub(super) fn watch_close(_: &WebView, _: &EventLoopProxy<UserEvent>, _: WindowId) {}

/// Whether a new-window request opens as a poof popup. A tab's sign-in and blank windows do; a popup
/// only opens further popups that the page sized itself.
#[cfg(windows)]
fn wants_popup(url: &str, has_geometry: bool, from_tab: bool) -> bool {
    if !from_tab {
        return has_geometry;
    }
    let is_blank = url == "about:blank";
    // Ctrl+click / middle click opens a background tab, which the tab's own handler does.
    if !has_geometry && !is_blank && background_click_modifier() {
        return false;
    }
    has_geometry || is_blank || super::webview::is_auth_url(url)
}

/// The popup request a new-window event stands for, or `None` when WebView2 keeps the request (not a
/// poof popup). The deferral is taken here, so the main loop can answer the request later.
#[cfg(windows)]
fn popup_request(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NewWindowRequestedEventArgs,
    environment: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment,
    from_tab: bool,
) -> Option<PopupRequest> {
    use crate::events::ComSend;
    use windows::core::{BOOL, PWSTR};

    let mut uri = PWSTR::null();
    let mut url = String::new();
    if (unsafe { args.Uri(&mut uri) }).is_ok() && !uri.is_null() {
        url = super::platform::take_com_string(uri).unwrap_or_default();
    }
    let (mut has_size, mut has_position): (BOOL, BOOL) = (false.into(), false.into());
    let (mut width, mut height) = (0, 0);
    if let Ok(features) = unsafe { args.WindowFeatures() } {
        let _ = unsafe { features.HasSize(&mut has_size) };
        let _ = unsafe { features.HasPosition(&mut has_position) };
        let _ = unsafe { features.Width(&mut width) };
        let _ = unsafe { features.Height(&mut height) };
    }
    let size = has_size.as_bool().then_some((width as f64, height as f64));
    let has_geometry = has_size.as_bool() || has_position.as_bool();
    if !wants_popup(&url, has_geometry, from_tab) {
        return None;
    }
    let deferral = unsafe { args.GetDeferral() }.ok()?;
    Some(PopupRequest {
        size,
        environment: ComSend(environment.clone()),
        args: ComSend(args.clone()),
        deferral: ComSend(deferral),
    })
}

/// Hooks `NewWindowRequested` on the UI thread. Matching requests are deferred and handed to
/// the main loop, which builds the window and attaches it (`open_popup_window`).
#[cfg(windows)]
pub(super) fn watch_popups(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, from_tab: bool) {
    use webview2_com::NewWindowRequestedEventHandler;
    let environment = wv.environment();
    let proxy = proxy.clone();
    unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else {
            return;
        };
        let handler = NewWindowRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let Some(request) = popup_request(&args, &environment, from_tab) else {
                return Ok(());
            };
            if proxy.send_event(UserEvent::Popup(request)).is_err() {
                log::warn!("popup request dropped: the event loop is gone");
            }
            Ok(())
        }));
        let mut token = 0;
        if let Err(error) = core.add_NewWindowRequested(&handler, &mut token) {
            log::warn!("registering popup handler failed: {error}");
        }
    }
}

#[cfg(not(windows))]
pub(super) fn watch_popups(_: &WebView, _: &EventLoopProxy<UserEvent>, _: bool) {}
