//! The connection to the inspected page's DevTools protocol (WebView2 only).

use super::protocol::DevToolsQueue;
#[cfg(windows)]
use super::protocol::{error_reply, DISABLE_ON_CLOSE, EVENTS};
use super::*;

/// Listens to the page's protocol events and makes protocol calls for the panel. Dropping it
/// stops both, and switches off what the panel had turned on in the page, so a closed DevTools
/// costs the page nothing.
#[cfg(windows)]
pub(in crate::browser) struct Session {
    core: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    subscriptions: Vec<(
        webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2DevToolsProtocolEventReceiver,
        i64,
    )>,
}

#[cfg(windows)]
impl Session {
    /// Subscribes to the events the panel shows. They are queued, and `UserEvent::DevToolsEvents`
    /// tells the browser when the queue goes from empty to not empty.
    pub(in crate::browser) fn start(
        webview: &WebView,
        queue: Arc<DevToolsQueue>,
        proxy: EventLoopProxy<UserEvent>,
    ) -> Result<Self> {
        use webview2_com::{take_pwstr, DevToolsProtocolEventReceivedEventHandler};
        use windows::core::{HSTRING, PWSTR};

        let core = unsafe { webview.controller().CoreWebView2()? };
        let mut session = Session {
            core,
            subscriptions: Vec::new(),
        };
        for &name in EVENTS {
            let receiver = unsafe {
                session
                    .core
                    .GetDevToolsProtocolEventReceiver(&HSTRING::from(name))?
            };
            let (queue, proxy) = (Arc::clone(&queue), proxy.clone());
            let handler =
                DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut json = PWSTR::null();
                    unsafe { args.ParameterObjectAsJson(&mut json)? };
                    if queue.push(name, take_pwstr(json)) {
                        let _ = proxy.send_event(UserEvent::DevToolsEvents);
                    }
                    Ok(())
                }));
            let mut token = 0;
            unsafe { receiver.add_DevToolsProtocolEventReceived(&handler, &mut token)? };
            session.subscriptions.push((receiver, token));
        }
        Ok(session)
    }

    /// Makes one protocol call; the answer comes back as `UserEvent::DevToolsReply`.
    pub(in crate::browser) fn call(
        &self,
        id: u64,
        method: &str,
        params: &Value,
        proxy: &EventLoopProxy<UserEvent>,
    ) {
        let proxy = proxy.clone();
        let answer_proxy = proxy.clone();
        let started = cdp(&self.core, method, params.to_string(), move |reply| {
            let reply = reply.unwrap_or_else(|| error_reply("The page did not accept the call"));
            let _ = answer_proxy.send_event(UserEvent::DevToolsReply { id, reply });
        });
        if !started {
            let reply = error_reply("The page could not be reached");
            let _ = proxy.send_event(UserEvent::DevToolsReply { id, reply });
        }
    }
}

#[cfg(windows)]
impl Drop for Session {
    fn drop(&mut self) {
        for (receiver, token) in &self.subscriptions {
            let _ = unsafe { receiver.remove_DevToolsProtocolEventReceived(*token) };
        }
        for method in DISABLE_ON_CLOSE {
            cdp(&self.core, method, "{}".to_string(), |_| {});
        }
    }
}

/// Off Windows there is no protocol connection; opening DevTools says so instead.
#[cfg(not(windows))]
#[allow(dead_code)]
pub(in crate::browser) struct Session;

#[cfg(not(windows))]
#[allow(dead_code)]
impl Session {
    pub(in crate::browser) fn call(
        &self,
        _: u64,
        _: &str,
        _: &Value,
        _: &EventLoopProxy<UserEvent>,
    ) {
    }
}
