//! WebView2 event hooks that report page state to the main loop. Windows only; elsewhere the
//! page-side script covers what it can. (Downloads are hooked in `download_hooks.rs`.)

use super::*;

/// Hooks everything a tab's WebView reports natively: shortcuts, address, favicon, fullscreen,
/// focus and crashes. `tab` is the tab id baked into every message.
#[cfg(windows)]
pub(super) fn attach_native_handlers(
    wv: &WebView,
    proxy: &EventLoopProxy<UserEvent>,
    tab: &str,
    initial_url: &str,
) {
    register_browser_shortcuts(wv, proxy.clone(), tab.to_string());
    watch_source_changes(wv, proxy, tab);
    watch_navigation_errors(wv, tab, initial_url);
    watch_favicons(wv, proxy, tab);
    watch_fullscreen(wv, proxy, tab);
    watch_focus(wv, proxy, tab);
    watch_zoom(wv, proxy, tab);
    watch_crashes(wv, proxy, tab);
    watch_downloads(wv, proxy, tab);
    popup_watch::watch_popups(wv, proxy, true);
    context_menu::watch_context_menu(wv, proxy, tab);
    show_link_status(wv);
}

/// Replaces WebView2's network error document without changing the failed URL in the tab.
/// Watches a popup's page. When it loads, the popup is shown; when it fails, the browser is told (the error
/// page is not shown in a popup, and a failed popup is opened again, then closed with a message). A navigation
/// the popup cancels itself is neither.
#[cfg(windows)]
pub(super) fn watch_popup_failure(wv: &WebView, proxy: &EventLoopProxy<UserEvent>) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, NavigationCompletedEventHandler};
    use windows::core::BOOL;
    let proxy = proxy.clone();
    unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else {
            return;
        };
        let handler = NavigationCompletedEventHandler::create(Box::new(move |_sender, args| {
            let Some(args) = args else { return Ok(()) };
            let mut succeeded = BOOL::default();
            if args.IsSuccess(&mut succeeded).is_err() {
                return Ok(());
            }
            if succeeded.as_bool() {
                let _ = proxy.send_event(UserEvent::ExtPopupReady);
                return Ok(());
            }
            let mut status = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
            if args.WebErrorStatus(&mut status).is_ok()
                && status != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED
            {
                let _ = proxy.send_event(UserEvent::ExtPopupFailed);
            }
            Ok(())
        }));
        let mut token = 0;
        let _ = core.add_NavigationCompleted(&handler, &mut token);
    }
}

#[cfg(windows)]
fn watch_navigation_errors(wv: &WebView, tab: &str, initial_url: &str) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use webview2_com::{
        ExecuteScriptCompletedHandler, Microsoft::Web::WebView2::Win32::*,
        NavigationCompletedEventHandler, NavigationStartingEventHandler,
    };
    use windows::core::{Interface, BOOL, PCWSTR, PWSTR};
    use windows::Win32::System::Com::CoTaskMemFree;

    let latest_navigation = Arc::new(AtomicU64::new(0));
    let latest_url = Arc::new(Mutex::new(initial_url.to_string()));
    unsafe {
        match wv.controller().CoreWebView2() {
            Ok(core) => {
                let starting_navigation = Arc::clone(&latest_navigation);
                let starting_url = Arc::clone(&latest_url);
                let starting =
                    NavigationStartingEventHandler::create(Box::new(move |_sender, args| {
                        let Some(args) = args else { return Ok(()) };
                        let mut id = 0;
                        if let Err(error) = args.NavigationId(&mut id) {
                            log::warn!("reading WebView2 navigation id failed: {error}");
                            return Ok(());
                        }
                        let mut uri = PWSTR::null();
                        if let Err(error) = args.Uri(&mut uri) {
                            log::warn!("reading WebView2 navigation address failed: {error}");
                            return Ok(());
                        }
                        if uri.is_null() {
                            return Ok(());
                        }
                        let address = uri.to_string().ok();
                        CoTaskMemFree(Some(uri.0 as *const std::ffi::c_void));
                        if let Some(address) = address.filter(|address| {
                            !address.starts_with("chromewebdata")
                                && !address.starts_with("chrome-error://")
                                && !address.starts_with("about:")
                        }) {
                            match starting_url.lock() {
                                Ok(mut latest_url) => *latest_url = address,
                                Err(_) => {
                                    log::warn!("locking the WebView2 navigation address failed");
                                    return Ok(());
                                }
                            }
                        }
                        starting_navigation.store(id, Ordering::Relaxed);
                        Ok(())
                    }));
                let mut starting_token = 0;
                if let Err(error) = core.add_NavigationStarting(&starting, &mut starting_token) {
                    log::warn!("registering WebView2 navigation-start handler failed: {error}");
                }

                let completed_navigation = Arc::clone(&latest_navigation);
                let completed_url = Arc::clone(&latest_url);
                let completed_tab = tab.to_string();
                let completed =
                    NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
                        let (Some(sender), Some(args)) = (sender, args) else {
                            return Ok(());
                        };
                        let mut id = 0;
                        if let Err(error) = args.NavigationId(&mut id) {
                            log::warn!("reading WebView2 navigation id failed: {error}");
                            return Ok(());
                        }
                        let latest = completed_navigation.load(Ordering::Relaxed);
                        if latest != 0 && latest != id {
                            return Ok(());
                        }

                        let address = match completed_url.lock() {
                            Ok(address) => address.clone(),
                            Err(_) => {
                                log::warn!("locking the failed WebView2 address failed");
                                return Ok(());
                            }
                        };

                        let mut succeeded = BOOL::default();
                        if let Err(error) = args.IsSuccess(&mut succeeded) {
                            log::warn!("reading WebView2 navigation result failed: {error}");
                            return Ok(());
                        }

                        let mut http_status = 0;
                        match args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
                            Ok(args2) => {
                                if let Err(error) = args2.HttpStatusCode(&mut http_status) {
                                    log::warn!("reading WebView2 HTTP status failed: {error}");
                                }
                            }
                            Err(error) => {
                                log::warn!("reading WebView2 HTTP status is unsupported: {error}");
                            }
                        }
                        // A site's own answer (a 404, or a refusal) is shown as the site sent it. The error page is
                        // only for navigations that got no answer at all.
                        if succeeded.as_bool() || http_status != 0 {
                            return Ok(());
                        }

                        let mut status = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
                        if let Err(error) = args.WebErrorStatus(&mut status) {
                            log::warn!("reading WebView2 navigation error failed: {error}");
                            return Ok(());
                        }
                        if status == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                            return Ok(());
                        }
                        // A link to a file: WebView2 turns the navigation into a download and reports the page as an
                        // aborted connection. The download is the result, so no error page is shown for it.
                        if status.0 == super::quiet_failures::WEB_ERROR_CONNECTION_ABORTED
                            && super::quiet_failures::is_file_address(&address)
                        {
                            return Ok(());
                        }
                        // A link to a file: the navigation became a download, and the download is the result.
                        if super::quiet_failures::take_failure(&completed_tab, &address) {
                            return Ok(());
                        }

                        let script =
                            match error_page::injection_script(status.0, http_status, &address) {
                                Ok(script) => script,
                                Err(error) => {
                                    log::warn!(
                                        "building the navigation error page failed: {error:#}"
                                    );
                                    return Ok(());
                                }
                            };
                        let wide: Vec<u16> =
                            script.encode_utf16().chain(std::iter::once(0)).collect();
                        let executed =
                            ExecuteScriptCompletedHandler::create(Box::new(|result, _| {
                                if let Err(error) = result {
                                    log::warn!("running the navigation error page failed: {error}");
                                }
                                Ok(())
                            }));
                        if let Err(error) = sender.ExecuteScript(PCWSTR(wide.as_ptr()), &executed) {
                            log::warn!("showing the navigation error page failed: {error}");
                        }
                        Ok(())
                    }));
                let mut completed_token = 0;
                if let Err(error) = core.add_NavigationCompleted(&completed, &mut completed_token) {
                    log::warn!("registering WebView2 navigation-complete handler failed: {error}");
                }
            }
            Err(error) => log::warn!("getting WebView2 core for navigation errors failed: {error}"),
        }
    }
}

#[cfg(not(windows))]
pub(super) fn attach_native_handlers(
    _wv: &WebView,
    _proxy: &EventLoopProxy<UserEvent>,
    _tab: &str,
    _initial_url: &str,
) {
}

/// Shows the real destination of a hovered link in the lower-left corner of the page.
///
/// wry switches WebView2's own status bubble off, so it is switched back on here. It is drawn by
/// the browser process, not the page: a site can neither fake nor hide where a link really goes,
/// which is what makes it useful against phishing. Popups call this too, as they have no URL bar.
#[cfg(windows)]
pub(super) fn show_link_status(wv: &WebView) {
    let enabled = unsafe {
        wv.controller()
            .CoreWebView2()
            .and_then(|core| core.Settings())
            .and_then(|settings| settings.SetIsStatusBarEnabled(true))
    };
    if let Err(error) = enabled {
        log::warn!("showing the link status bubble failed: {error}");
    }
}

#[cfg(not(windows))]
pub(super) fn show_link_status(_wv: &WebView) {}

/// Reports every top-level URL change (link clicks, redirects, history.pushState) from WebView2 itself,
/// so the address bar does not depend on the page-side script.
#[cfg(windows)]
fn watch_source_changes(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, tab: &str) {
    use webview2_com::SourceChangedEventHandler;
    use windows::core::PWSTR;
    use windows::Win32::System::Com::CoTaskMemFree;

    let source_proxy = proxy.clone();
    let source_tab = tab.to_string();
    unsafe {
        match wv.controller().CoreWebView2() {
            Ok(core) => {
                let handler = SourceChangedEventHandler::create(Box::new(move |sender, _| {
                    let Some(sender) = sender else { return Ok(()) };
                    let mut uri = PWSTR::null();
                    if sender.Source(&mut uri).is_err() || uri.is_null() {
                        return Ok(());
                    }
                    let value = uri.to_string().ok();
                    CoTaskMemFree(Some(uri.0 as *const std::ffi::c_void));
                    if let Some(value) = value {
                        let body = json!({ "t": "meta", "u": value }).to_string();
                        let _ = source_proxy.send_event(UserEvent::Page {
                            tab: source_tab.clone(),
                            body,
                        });
                    }
                    Ok(())
                }));
                let mut token = 0;
                if let Err(error) = core.add_SourceChanged(&handler, &mut token) {
                    log::warn!("registering WebView2 source handler failed: {error}");
                }
            }
            Err(error) => {
                log::warn!("getting WebView2 core for source handler failed: {error}")
            }
        }
    }
}

/// Reports the page's original favicon URI, so the sidebar can render SVGs and multi-resolution
/// ICO/PNG sources without rasterizing every icon to a small PNG snapshot first.
#[cfg(windows)]
fn watch_favicons(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, tab: &str) {
    use webview2_com::{FaviconChangedEventHandler, Microsoft::Web::WebView2::Win32::*};
    use windows::core::{Interface, PWSTR};
    use windows::Win32::System::Com::CoTaskMemFree;

    fn current_favicon_uri(core15: &ICoreWebView2_15) -> Option<String> {
        unsafe {
            let mut uri = PWSTR::null();
            core15.FaviconUri(&mut uri).ok()?;
            if uri.is_null() {
                return None;
            }
            let value = uri.to_string().ok();
            CoTaskMemFree(Some(uri.0 as *const std::ffi::c_void));
            value.filter(|value| ok_url(value, 4096, false))
        }
    }

    let favicon_proxy = proxy.clone();
    let favicon_tab = tab.to_string();
    let initial_proxy = favicon_proxy.clone();
    let initial_tab = favicon_tab.clone();
    unsafe {
        if let Ok(core) = wv.controller().CoreWebView2() {
            if let Ok(core15) = core.cast::<ICoreWebView2_15>() {
                let handler = FaviconChangedEventHandler::create(Box::new(move |sender, _| {
                    let Some(sender) = sender else { return Ok(()) };
                    let Ok(core15) = sender.cast::<ICoreWebView2_15>() else {
                        return Ok(());
                    };
                    let favicon = current_favicon_uri(&core15);
                    let body = json!({"t": "favicon", "f": favicon}).to_string();
                    let _ = favicon_proxy.send_event(UserEvent::Page {
                        tab: favicon_tab.clone(),
                        body,
                    });
                    Ok(())
                }));
                let mut token = 0;
                if let Err(error) = core15.add_FaviconChanged(&handler, &mut token) {
                    log::warn!("registering WebView2 favicon handler failed: {error}");
                }
                // The initial navigation may have started before the handler was attached.
                let favicon = current_favicon_uri(&core15);
                let body = json!({"t": "favicon", "f": favicon}).to_string();
                let _ = initial_proxy.send_event(UserEvent::Page {
                    tab: initial_tab,
                    body,
                });
            } else {
                log::warn!("WebView2 runtime lacks native favicon support (ICoreWebView2_15)");
            }
        }
    }
}

/// Reports fullscreen requests from the native host, so cross-origin and nested frames work
/// without JavaScript IPC or postMessage relays.
#[cfg(windows)]
fn watch_fullscreen(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, tab: &str) {
    use webview2_com::ContainsFullScreenElementChangedEventHandler;
    use windows::core::BOOL;

    let fullscreen_proxy = proxy.clone();
    let fullscreen_tab = tab.to_string();
    unsafe {
        match wv.controller().CoreWebView2() {
            Ok(core) => {
                let handler = ContainsFullScreenElementChangedEventHandler::create(Box::new(
                    move |sender, _| {
                        let Some(sender) = sender else { return Ok(()) };
                        let mut contains = BOOL::default();
                        if let Err(error) = sender.ContainsFullScreenElement(&mut contains) {
                            log::warn!("reading WebView2 fullscreen state failed: {error}");
                            return Ok(());
                        }
                        let _ = fullscreen_proxy.send_event(UserEvent::Fullscreen {
                            tab: fullscreen_tab.clone(),
                            active: contains.as_bool(),
                        });
                        Ok(())
                    },
                ));
                let mut token = 0;
                if let Err(error) = core.add_ContainsFullScreenElementChanged(&handler, &mut token)
                {
                    log::warn!("registering WebView2 fullscreen handler failed: {error}");
                }
            }
            Err(error) => {
                log::warn!("getting WebView2 core for fullscreen handler failed: {error}")
            }
        }
    }
}

/// Reports zoom changes (Ctrl+wheel, Ctrl +/-, pinch) so the browser can remember them per site.
#[cfg(windows)]
fn watch_zoom(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, tab: &str) {
    use webview2_com::ZoomFactorChangedEventHandler;
    let zoom_proxy = proxy.clone();
    let zoom_tab = tab.to_string();
    unsafe {
        let handler = ZoomFactorChangedEventHandler::create(Box::new(move |controller, _| {
            let Some(controller) = controller else {
                return Ok(());
            };
            let mut factor = 1.0f64;
            if controller.ZoomFactor(&mut factor).is_ok() {
                let _ = zoom_proxy.send_event(UserEvent::Zoom {
                    tab: zoom_tab.clone(),
                    factor,
                });
            }
            Ok(())
        }));
        let mut token = 0;
        if let Err(error) = wv.controller().add_ZoomFactorChanged(&handler, &mut token) {
            log::warn!("registering WebView2 zoom handler failed: {error}");
        }
    }
}

/// Reports when the page's WebView takes keyboard focus (used to track the active split pane).
#[cfg(windows)]
fn watch_focus(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, tab: &str) {
    use webview2_com::FocusChangedEventHandler;
    let focus_proxy = proxy.clone();
    let focus_tab = tab.to_string();
    unsafe {
        let handler = FocusChangedEventHandler::create(Box::new(move |_, _| {
            let _ = focus_proxy.send_event(UserEvent::Page {
                tab: focus_tab.clone(),
                body: r#"{"t":"focus"}"#.to_string(),
            });
            Ok(())
        }));
        let mut token = 0;
        if let Err(error) = wv.controller().add_GotFocus(&handler, &mut token) {
            log::warn!("registering WebView2 focus handler failed: {error}");
        }
    }
}

/// Crash recovery: a dead renderer (or browser process) is reported to the main loop, which
/// recreates the WebView instead of leaving a blank or frozen tab.
#[cfg(windows)]
fn watch_crashes(wv: &WebView, proxy: &EventLoopProxy<UserEvent>, tab: &str) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};

    let crash_proxy = proxy.clone();
    let crash_tab = tab.to_string();
    unsafe {
        match wv.controller().CoreWebView2() {
            Ok(core) => {
                let handler = ProcessFailedEventHandler::create(Box::new(move |_sender, args| {
                    let Some(args) = args else { return Ok(()) };
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
                    args.ProcessFailedKind(&mut kind)?;
                    let browser = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
                    let render = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED;
                    if browser || render {
                        let _ = crash_proxy.send_event(UserEvent::TabCrashed {
                            tab: crash_tab.clone(),
                            browser,
                        });
                    }
                    Ok(())
                }));
                let mut token = 0;
                if let Err(error) = core.add_ProcessFailed(&handler, &mut token) {
                    log::warn!("registering WebView2 crash handler failed: {error}");
                }
            }
            Err(error) => {
                log::warn!("getting WebView2 core for crash handler failed: {error}")
            }
        }
    }
}
