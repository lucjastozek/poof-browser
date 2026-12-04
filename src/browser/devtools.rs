//! The Developer Tools panel: opening and closing it, and what it needs from the browser.
//!
//! The panel is our own page (`ui/devtools/`). It talks to the inspected page through the page's
//! DevTools protocol: calls go out through `bridge`, events come back through `protocol::DevToolsQueue`.
//! The header strip and resize handle around it are drawn by the sidebar (`sync_devtools_chrome`).

use super::*;

mod bridge;
mod css_edit;
mod css_rules;
mod panel;
mod plan;
mod project;
mod protocol;
mod source;

pub(super) use bridge::Session as DevToolsSession;
#[cfg(windows)]
use panel::panel_html;
use panel::{PanelMessage, PANEL_MESSAGE_MAX};
pub(super) use protocol::DevToolsQueue;
pub(super) use source::SourceState as DevToolsSource;

impl Browser {
    /// F12: opens or closes the docked panel. It is refused while a split view is open.
    pub(super) fn toggle_devtools(&mut self) -> Result<()> {
        if !self.devtools_open && self.split.is_some() {
            self.toast("Close split view to use Developer Tools.");
            return Ok(());
        }
        if self.devtools_open {
            self.close_devtools();
            return Ok(());
        }
        self.devtools_open = true;
        self.relayout();
        if let Err(error) = self.attach_devtools() {
            self.close_devtools();
            return Err(error);
        }
        Ok(())
    }

    /// Closes the panel and drops its WebView (freeing its memory) and its protocol connection,
    /// which also switches off what the panel turned on in the page.
    pub(super) fn close_devtools(&mut self) {
        // The Design tab's Lens lives in the page only while the panel is open.
        let page = self
            .devtools_tab
            .as_deref()
            .and_then(|id| self.tabs.iter().find(|tab| tab.id == id))
            .and_then(|tab| tab.webview.as_ref());
        if let Some(page) = page {
            let _ = page.evaluate_script("window.__poofLens&&window.__poofLens.destroy()");
        }
        self.devtools_source.forget_plans();
        self.devtools_open = false;
        self.devtools_tab = None;
        self.devtools_session = None;
        self.devtools_events.clear();
        if let Some(devtools) = self.devtools.take() {
            let _ = devtools.set_visible(false);
            drop(devtools);
        }
        self.relayout();
        if let Some(wv) = self.visible_webview() {
            let _ = wv.focus();
        }
    }

    /// Forwards native Alt-key state to the Design tab without trusting page messages.
    pub(super) fn on_devtools_aim(&self, tab: &str, active: bool) {
        if !self.devtools_open || self.devtools_tab.is_none() {
            return;
        }
        if !tab.is_empty() && self.devtools_tab.as_deref() != Some(tab) {
            return;
        }
        self.devtools_run(&format!(
            "window.__devtools&&window.__devtools.aim({active})"
        ));
    }

    /// Connects the panel to the visible tab, or just relayouts if it already shows that tab.
    pub(super) fn attach_devtools(&mut self) -> Result<()> {
        let Some(tab_id) = self.visible.clone() else {
            self.close_devtools();
            self.toast("Open a page before opening Developer Tools.");
            return Ok(());
        };
        if self.devtools_tab.as_deref() == Some(tab_id.as_str()) && self.devtools.is_some() {
            self.relayout();
            return Ok(());
        }
        #[cfg(windows)]
        {
            let started = self
                .tabs
                .iter()
                .find(|tab| tab.id == tab_id)
                .and_then(|tab| tab.webview.as_ref())
                .map(|wv| {
                    DevToolsSession::start(
                        wv,
                        Arc::clone(&self.devtools_events),
                        self.proxy.clone(),
                    )
                });
            let session = match started {
                None => {
                    self.close_devtools();
                    return Ok(());
                }
                Some(Err(error)) => {
                    self.close_devtools();
                    self.toast(&format!("Developer Tools could not attach: {error}"));
                    return Ok(());
                }
                Some(Ok(session)) => session,
            };
            self.devtools_events.clear();
            // The old connection (another tab) switches itself off as it is replaced.
            self.devtools_session = Some(session);
            if self.devtools.is_some() {
                self.devtools_run("window.__devtools&&window.__devtools.reset()");
            } else if let Err(error) = self.open_devtools_view(&tab_id) {
                self.close_devtools();
                self.toast(&format!("Could not open Developer Tools: {error}"));
                return Ok(());
            }
            self.devtools_tab = Some(tab_id);
            self.push_devtools_config();
            self.relayout();
            if !self.overlay && !self.fullscreen {
                if let Some(devtools) = self.devtools.as_ref() {
                    let _ = devtools.focus();
                }
            }
        }
        #[cfg(not(windows))]
        {
            self.close_devtools();
            self.toast("Embedded Developer Tools are available on Windows only.");
        }
        Ok(())
    }

    /// Creates the panel's WebView with its page.
    #[cfg(windows)]
    fn open_devtools_view(&mut self, tab: &str) -> Result<()> {
        let layout = self.layout();
        let message_proxy = self.proxy.clone();
        let link_proxy = self.proxy.clone();
        let builder = WebViewBuilder::new_with_web_context(&mut self.ui_ctx)
            .with_bounds(layout.tools.unwrap_or(layout.page))
            .with_visible(false)
            .with_devtools(false)
            .with_html(panel_html())
            .with_ipc_handler(move |req| {
                let _ = message_proxy.send_event(UserEvent::DevToolsPanel {
                    body: req.into_body(),
                });
            })
            // Only the panel's own page may load here, so page content can never take over a
            // WebView that can run code in the inspected page.
            .with_navigation_handler(|target| {
                target.starts_with("about:blank") || target.starts_with("data:text/html")
            })
            .with_new_window_req_handler(move |url, _features| {
                let _ = link_proxy.send_event(UserEvent::OpenTab { url });
                NewWindowResponse::Deny
            });
        // This WebView shares the sidebar's user-data folder (`ui_ctx`). WebView2 refuses to
        // create a second environment for one folder with different browser arguments, so it
        // must use exactly the sidebar's list or the page never loads (empty panel).
        let builder = {
            use wry::WebViewBuilderExtWindows;
            builder.with_additional_browser_args(WEBVIEW2_UI_ARGS)
        };
        let devtools = builder.build_as_child(&self.window)?;
        register_browser_shortcuts(&devtools, self.proxy.clone(), tab.to_string());
        self.devtools = Some(devtools);
        Ok(())
    }

    /// Runs a script in the panel's page, if it is open.
    fn devtools_run(&self, script: &str) {
        if let Some(devtools) = self.devtools.as_ref() {
            let _ = devtools.evaluate_script(script);
        }
    }

    /// Tells the panel the theme and the current space's accent colour, so it matches the sidebar.
    pub(super) fn push_devtools_config(&self) {
        if self.devtools.is_none() {
            return;
        }
        let dark = match self.p.theme.as_str() {
            "dark" => true,
            "light" => false,
            _ => self.window.theme() == Theme::Dark,
        };
        let config = json!({ "dark": dark, "accent": self.cur_space().color });
        self.devtools_run(&format!(
            "window.__devtools&&window.__devtools.config({config})"
        ));
    }

    /// A message from the panel's page.
    pub(super) fn on_devtools_panel(&mut self, body: &str) {
        if body.len() > PANEL_MESSAGE_MAX || self.devtools.is_none() {
            return;
        }
        match serde_json::from_str::<PanelMessage>(body) {
            Ok(PanelMessage::Ready) => self.push_devtools_config(),
            Ok(PanelMessage::Open { u, l, c }) => self.open_in_editor(EditorTarget { u, l, c }),
            Ok(PanelMessage::Cdp { id, method, params }) => {
                self.devtools_call(id, &method, &params)
            }
            Ok(PanelMessage::Plan { id, rules }) => self.devtools_plan(id, rules),
            Ok(PanelMessage::Write { id }) => self.devtools_write(id),
            Ok(PanelMessage::Undo) => self.devtools_undo(),
            Ok(PanelMessage::Detect { sheets }) => self.devtools_detect(sheets),
            Ok(PanelMessage::Boost { rules }) => self.devtools_boost(rules),
            Err(error) => log::warn!("unreadable DevTools panel message: {error}"),
        }
    }

    fn devtools_call(&mut self, id: u64, method: &str, params: &Value) {
        let refused = if !protocol::is_allowed(method) {
            Some("That protocol call is not allowed")
        } else if self.devtools_session.is_none() {
            Some("DevTools is not attached to a page")
        } else {
            None
        };
        if let Some(why) = refused {
            self.devtools_reply(id, &protocol::error_reply(why));
        } else if let Some(session) = self.devtools_session.as_ref() {
            session.call(id, method, params, &self.proxy);
        }
    }

    /// Hands a protocol answer to the panel.
    pub(super) fn devtools_reply(&self, id: u64, reply: &str) {
        self.devtools_run(&protocol::reply_script(id, reply));
    }

    /// Hands everything the page reported since the last time to the panel in one message.
    pub(super) fn devtools_flush_events(&self) {
        let batch = self.devtools_events.take();
        if !batch.is_empty() && self.devtools_session.is_some() {
            self.devtools_run(&protocol::events_script(&batch));
        }
    }

    /// Shows, moves or hides the resize handle and header strip drawn by the sidebar WebView.
    pub(super) fn sync_devtools_chrome(&self, layout: &Layout) {
        let visible = self.devtools_open && !self.overlay && !self.fullscreen;
        let cfg = layout.header.filter(|_| visible).map(|header| {
            json!({
                "header": header,
                "handle": layout.handle,
                "position": self.p.devtools_position,
                "gap": self.inset(),
                "box": self.content_box(),
            })
        });
        if cfg.is_none() && !self.chrome_shown.get() {
            return;
        }
        self.chrome_shown.set(cfg.is_some());
        let arg = cfg.map(|c| c.to_string()).unwrap_or_else(|| "null".into());
        let _ = self
            .sidebar
            .evaluate_script(&call_script(DEVTOOLS_CHROME_JS, arg));
    }
}
