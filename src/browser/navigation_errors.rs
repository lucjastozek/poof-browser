//! Navigation results that decide whether a failed page gets an error page: the tab's own
//! navigations and popup windows. This module reads WebView2's results and hands them to the event loop; the
//! decision is made there (see `error_page.rs`), once the failure has settled.

use super::*;
#[cfg(windows)]
use crate::events::FailedNavigation;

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

/// Hands a failed navigation to the event loop once it has settled: after `error_page::SETTLE`, so a navigation
/// another one follows at once, or a download reported just after it, is not shown. Runs on its own short
/// thread, so the UI thread is not held.
#[cfg(windows)]
fn settle_failed_navigation(proxy: &EventLoopProxy<UserEvent>, failed: FailedNavigation) {
    let proxy = proxy.clone();
    std::thread::spawn(move || {
        std::thread::sleep(error_page::SETTLE);
        let _ = proxy.send_event(UserEvent::NavigationSettled(failed));
    });
}

/// Remembers where the latest navigation went, so the completion hook can tell whether it is still the
/// newest one, and notes the navigation for the download check. Internal addresses of WebView2's own error
/// pages are not remembered.
#[cfg(windows)]
fn on_navigation_starting(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationStartingEventArgs,
    tab: &str,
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
    // Recorded before the address is read: a navigation whose address cannot be read still replaces the older ones.
    latest_navigation.store(id, Ordering::Relaxed);
    super::quiet_failures::note_navigation(tab);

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
            Err(_) => log::warn!("locking the WebView2 navigation address failed"),
        }
    }
}

/// What WebView2 reports about a completed navigation, or `None` when the result cannot be read.
#[cfg(windows)]
fn read_completion(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationCompletedEventArgs,
) -> Option<super::quiet_failures::Completion> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2NavigationCompletedEventArgs2, COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN,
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
        Err(error) => log::warn!("reading WebView2 HTTP status is unsupported: {error}"),
    }
    let mut web_error = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
    if let Err(error) = unsafe { args.WebErrorStatus(&mut web_error) } {
        // An HTTP error status still gets its page, which says what the status means.
        if !(400..600).contains(&http_status) {
            log::warn!("reading WebView2 navigation error failed: {error}");
            return None;
        }
    }
    Some(super::quiet_failures::Completion {
        succeeded: succeeded.as_bool(),
        web_error: web_error.0,
        http_status,
    })
}

/// Reports a failed navigation in `tab` to the event loop once it has settled, unless the navigation needs no
/// error page. Navigations are tracked by WebView2's navigation id, so only the newest one decides.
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
                let starting_tab = tab.to_string();
                let starting =
                    NavigationStartingEventHandler::create(Box::new(move |_sender, args| {
                        let Some(args) = args else { return Ok(()) };
                        on_navigation_starting(
                            &args,
                            &starting_tab,
                            &starting_navigation,
                            &starting_url,
                        );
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
                        let Some(completion) = read_completion(&args) else {
                            return Ok(());
                        };
                        if let Some(reason) =
                            super::quiet_failures::quiet_reason(&completion, &address)
                        {
                            log::debug!("no error page: {reason}");
                            return Ok(());
                        }
                        settle_failed_navigation(
                            &completed_proxy,
                            FailedNavigation {
                                tab: completed_tab.clone(),
                                navigation: id,
                                latest: Arc::clone(&completed_navigation),
                                web_error: completion.web_error,
                                http_status: completion.http_status,
                                address,
                            },
                        );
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
