//! Navigation results that decide whether a failed page gets an error page: the tab's own
//! navigations and popup windows.

use super::*;

/// Watches a popup's page: a load that succeeds shows the popup; a failure tells the browser, which opens
/// the popup again and closes it with a message (no error page is shown in a popup).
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

/// Shows an error page once its failed navigation has settled: after `error_page::SETTLE`, unless another
/// navigation has started in the meantime. Runs on its own short thread, so the UI thread is not held.
#[cfg(windows)]
fn show_error_page_after_settling(
    proxy: &EventLoopProxy<UserEvent>,
    latest: &Arc<std::sync::atomic::AtomicU64>,
    started: u64,
    tab: &str,
    script: String,
) {
    use std::sync::atomic::Ordering;
    let proxy = proxy.clone();
    let latest = Arc::clone(latest);
    let tab = tab.to_string();
    std::thread::spawn(move || {
        std::thread::sleep(error_page::SETTLE);
        if latest.load(Ordering::Relaxed) != started {
            return;
        }
        let _ = proxy.send_event(UserEvent::ShowErrorPage { tab, script });
    });
}

/// Remembers where the latest navigation went, so the completion hook can tell whether it is still the
/// newest one. Internal addresses of WebView2's own error pages are not remembered.
#[cfg(windows)]
fn on_navigation_starting(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationStartingEventArgs,
    latest_navigation: &std::sync::atomic::AtomicU64,
    latest_url: &std::sync::Mutex<String>,
) {
    use std::sync::atomic::Ordering;
    use windows::core::PWSTR;

    let mut id = 0;
    if let Err(error) = unsafe { args.NavigationId(&mut id) } {
        log::warn!("reading WebView2 navigation id failed: {error}");
        return;
    }
    let mut uri = PWSTR::null();
    if let Err(error) = unsafe { args.Uri(&mut uri) } {
        log::warn!("reading WebView2 navigation address failed: {error}");
        return;
    }
    if uri.is_null() {
        return;
    }
    let address = super::platform::take_com_string(uri);
    if let Some(address) = address.filter(|address| {
        !address.starts_with("chromewebdata")
            && !address.starts_with("chrome-error://")
            && !address.starts_with("about:")
    }) {
        match latest_url.lock() {
            Ok(mut latest_url) => *latest_url = address,
            Err(_) => {
                log::warn!("locking the WebView2 navigation address failed");
                return;
            }
        }
    }
    latest_navigation.store(id, Ordering::Relaxed);
}

/// The error page script for a navigation that failed, or `None` when the navigation needs no error page:
/// a cancelled one, a link to a file (its download is the result), or one the tab expected to fail.
#[cfg(windows)]
fn failed_navigation_script(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationCompletedEventArgs,
    address: &str,
    tab: &str,
) -> Option<String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2NavigationCompletedEventArgs2,
        COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED, COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN,
    };
    use windows::core::{Interface, BOOL};

    let mut succeeded = BOOL::default();
    if let Err(error) = unsafe { args.IsSuccess(&mut succeeded) } {
        log::warn!("reading WebView2 navigation result failed: {error}");
        return None;
    }
    let mut http_status = 0;
    match args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
        Ok(args2) => {
            if let Err(error) = unsafe { args2.HttpStatusCode(&mut http_status) } {
                log::warn!("reading WebView2 HTTP status failed: {error}");
            }
        }
        Err(error) => {
            log::warn!("reading WebView2 HTTP status is unsupported: {error}");
        }
    }
    // An HTTP error status gets the error page, which says what the status means. WebView2 may still
    // report such a response as a success, and would otherwise show its own page.
    let http_error = (400..600).contains(&http_status);
    if !http_error && (succeeded.as_bool() || http_status != 0) {
        return None;
    }

    let mut status = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
    if let Err(error) = unsafe { args.WebErrorStatus(&mut status) } {
        if !http_error {
            log::warn!("reading WebView2 navigation error failed: {error}");
            return None;
        }
    }
    if status == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
        return None;
    }
    if status.0 == super::quiet_failures::WEB_ERROR_CONNECTION_ABORTED
        && super::quiet_failures::is_file_address(address)
    {
        return None;
    }
    if super::quiet_failures::take_failure(tab, address) {
        return None;
    }
    match error_page::injection_script(status.0, http_status, address) {
        Ok(script) => Some(script),
        Err(error) => {
            log::warn!("building the navigation error page failed: {error:#}");
            None
        }
    }
}

/// Shows an error page for a failed navigation in `tab`, unless the tab's own page answered with a load.
/// Navigations are tracked by WebView2's navigation id, so only the newest one decides.
#[cfg(windows)]
pub(super) fn watch_navigation_errors(
    wv: &WebView,
    proxy: &EventLoopProxy<UserEvent>,
    tab: &str,
    initial_url: &str,
) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use webview2_com::{NavigationCompletedEventHandler, NavigationStartingEventHandler};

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
                        on_navigation_starting(&args, &starting_navigation, &starting_url);
                        Ok(())
                    }));
                let mut starting_token = 0;
                if let Err(error) = core.add_NavigationStarting(&starting, &mut starting_token) {
                    log::warn!("registering WebView2 navigation-start handler failed: {error}");
                }

                let completed_navigation = Arc::clone(&latest_navigation);
                let completed_url = Arc::clone(&latest_url);
                let completed_tab = tab.to_string();
                let completed_proxy = proxy.clone();
                let completed =
                    NavigationCompletedEventHandler::create(Box::new(move |sender, args| {
                        let (Some(_), Some(args)) = (sender, args) else {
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
                        if let Some(script) =
                            failed_navigation_script(&args, &address, &completed_tab)
                        {
                            show_error_page_after_settling(
                                &completed_proxy,
                                &completed_navigation,
                                latest,
                                &completed_tab,
                                script,
                            );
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
