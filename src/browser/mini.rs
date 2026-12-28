//! The mini window: a small chrome-less window for links from other apps and quick searches.

use super::popup::{popup_bar_html, Popup, BAR_HEIGHT};
use super::*;
use tao::{dpi::LogicalSize, event_loop::EventLoopWindowTarget};

const MINI_SIZE: (f64, f64) = (420.0, 640.0);
const MINI_MIN: (f64, f64) = (320.0, 240.0);

pub(super) fn peek_script(on: bool) -> String {
    PEEK_JS.replace("__ON__", if on { "true" } else { "false" })
}

pub(super) fn bar_ipc(
    proxy: EventLoopProxy<UserEvent>,
    make: impl Fn(String) -> UserEvent + 'static,
) -> impl Fn(wry::http::Request<String>) + 'static {
    move |req| {
        let cmd = serde_json::from_str::<Value>(req.body())
            .ok()
            .and_then(|v| v["cmd"].as_str().map(str::to_string));
        if let Some(cmd) = cmd {
            let _ = proxy.send_event(make(cmd));
        }
    }
}

impl Browser {
    /// Whether a link from another app should open in the mini window.
    pub(super) fn wants_mini(&self, url: &str) -> bool {
        self.p.mini_window
            && url
                .get(..4)
                .is_some_and(|head| head.eq_ignore_ascii_case("http"))
    }

    /// Opens the mini window; with an empty address it starts as a quick search.
    pub(crate) fn open_mini_window(
        &mut self,
        url: &str,
        target: &EventLoopWindowTarget<UserEvent>,
    ) {
        if !self.p.mini_window {
            return;
        }
        if let Err(error) = self.build_mini(url, target) {
            log::warn!("mini window failed: {error:#}");
            if ok_url(url, 4096, false) {
                let _ = self.new_tab(url);
            }
        }
    }

    fn build_mini(&mut self, url: &str, target: &EventLoopWindowTarget<UserEvent>) -> Result<()> {
        use tao::window::WindowBuilder;
        let size = LogicalSize::new(MINI_SIZE.0, MINI_SIZE.1 + BAR_HEIGHT);
        let window = WindowBuilder::new()
            .with_title("poof")
            .with_decorations(false)
            .with_always_on_top(true)
            .with_window_icon(crate::app_icon::window_icon())
            .with_inner_size(size)
            .with_min_inner_size(LogicalSize::new(MINI_MIN.0, MINI_MIN.1 + BAR_HEIGHT))
            .build(target)?;
        let id = window.id();

        let html = popup_bar_html(&self.p.theme, &self.cur_space().color, "", "mini");
        let bar_ipc = bar_ipc(self.proxy.clone(), move |cmd| UserEvent::PopupCmd {
            window: id,
            cmd,
        });
        let bar_builder = WebViewBuilder::new_with_web_context(&mut self.ui_ctx)
            .with_bounds(rect(0.0, 0.0, size.width, BAR_HEIGHT))
            .with_devtools(false)
            .with_html(html)
            .with_ipc_handler(bar_ipc);
        #[cfg(windows)]
        let bar_builder = {
            use wry::WebViewBuilderExtWindows;
            bar_builder.with_additional_browser_args(WEBVIEW2_UI_ARGS)
        };
        let bar = bar_builder.build_as_child(&window)?;

        let profile_id = self.cur_space().profile_id.clone();
        let dir = self.root.join("profiles").join(&profile_id);
        let (title_proxy, link_proxy) = (self.proxy.clone(), self.proxy.clone());
        let start = if ok_url(url, 4096, false) {
            url.to_string()
        } else {
            "about:blank".to_string()
        };
        let scrollbar = scrollbar_script(&self.cur_space().color, true);
        let ctx = self
            .contexts
            .entry(profile_id)
            .or_insert_with(|| WebContext::new(Some(dir)));
        let page_builder = WebViewBuilder::new_with_web_context(ctx)
            .with_initialization_script_for_main_only(scrollbar, false)
            .with_bounds(rect(0.0, BAR_HEIGHT, size.width, size.height - BAR_HEIGHT))
            .with_devtools(false)
            .with_url(&start)
            .with_document_title_changed_handler(move |title| {
                let _ = title_proxy.send_event(UserEvent::PopupTitle { window: id, title });
            })
            .with_new_window_req_handler(move |url, _| {
                let _ = link_proxy.send_event(UserEvent::OpenTab { url });
                NewWindowResponse::Deny
            });
        #[cfg(windows)]
        let page_builder = {
            use wry::WebViewBuilderExtWindows;
            // Same options as the tabs of this profile: WebView2 refuses (or silently fails to
            // show) a second WebView on one data folder with different environment options.
            page_builder
                .with_browser_extensions_enabled(true)
                .with_additional_browser_args(WEBVIEW2_BROWSER_ARGS)
        };
        let page = page_builder.build_as_child(&window)?;
        let _ = page.set_visible(true);

        let popup = Popup {
            window,
            bar,
            page,
            mini: true,
        };
        popup.layout();
        let _ = popup.bar.focus();
        self.popups.insert(id, popup);
        Ok(())
    }
}
