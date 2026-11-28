//! One DevTools protocol call, shared by capture, site overrides and clearing site data.

use super::*;

/// One DevTools protocol call; `then` gets the reply, or `None` when the call failed.
#[cfg(windows)]
pub(super) fn cdp(
    core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    method: &str,
    params: String,
    then: impl FnOnce(Option<String>) + 'static,
) -> bool {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;

    let mut then = Some(then);
    let handler =
        CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, reply| {
            if let Some(then) = then.take() {
                then(result.ok().map(|_| reply));
            }
            Ok(())
        }));
    let started = unsafe {
        core.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &handler)
    };
    if let Err(error) = &started {
        log::warn!("DevTools call {method} failed: {error}");
    }
    started.is_ok()
}
