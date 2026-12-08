//! The popup of a pinned extension: a bubble under the toolbar, where the browser shows an extension's
//! popup. It is a page view over the page area (the way the link preview is), so the toolbar is never
//! covered. Only one is open at a time, and clicking the page, the sidebar or the same icon closes it.
//!
//! The bubble takes the size its page reports (see popup-size.js), the way Chrome sizes a popup to its
//! content. A popup whose page fails to load is opened once more before the browser gives up.

use super::*;
use crate::events::UserEvent;

/// The bubble's size in window pixels, before the page reports its own, and the limits on that size.
const POPUP_W: f64 = 360.0;
const POPUP_H: f64 = 560.0;
const POPUP_MIN_W: f64 = 160.0;
const POPUP_MIN_H: f64 = 120.0;
const POPUP_MAX_W: f64 = 800.0;
const POPUP_MAX_H: f64 = 600.0;
/// Space kept between the bubble and the edges of the page area.
const POPUP_MARGIN: f64 = 6.0;

/// Reports the popup page's size to the browser.
const POPUP_SIZE_JS: &str = include_str!("js/popup-size.js");

/// How long to wait before opening a popup again after its page failed to load: once, then again, then
/// the browser gives up (with a message).
const POPUP_RETRY_DELAYS_MS: [u64; 2] = [400, 1200];

/// The open popup. Dropping it closes the page.
pub(super) struct ExtPopup {
    pub(super) view: WebView,
    /// The extension page the popup shows.
    pub(super) url: String,
    /// The toolbar button's right edge in window pixels: the bubble lines up with it.
    pub(super) anchor_right: f64,
    /// The size the page reported, in window pixels; None until it has reported.
    pub(super) size: Option<[f64; 2]>,
    /// How many times the page has been opened again after failing (0 for the first try).
    pub(super) attempt: u8,
}

/// Whether `url` is an extension's own page: `chrome-extension://<id>/...` with a well-formed ID.
pub(super) fn is_extension_page(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| {
        u.scheme() == "chrome-extension"
            && u.host_str()
                .is_some_and(crate::extensions::store::is_extension_id)
    })
}

/// The size a popup page reported, from its message `{"t":"popup_size","w":W,"h":H}`.
pub(super) fn parse_popup_size(body: &str) -> Option<[f64; 2]> {
    let msg: Value = serde_json::from_str(body).ok()?;
    if msg["t"].as_str()? != "popup_size" {
        return None;
    }
    let w = msg["w"].as_f64()?;
    let h = msg["h"].as_f64()?;
    (w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0).then_some([w, h])
}

/// The bubble's box in window pixels `[x, y, w, h]`: under the toolbar, its right edge at the button's right
/// edge, sized to the page's `size` (or the default), and kept inside the page area `content`.
pub(super) fn popup_box(content: [f64; 4], anchor_right: f64, size: Option<[f64; 2]>) -> [f64; 4] {
    let [cx, cy, cw, ch] = content;
    let (want_w, want_h) = match size {
        Some([w, h]) => (
            w.clamp(POPUP_MIN_W, POPUP_MAX_W),
            h.clamp(POPUP_MIN_H, POPUP_MAX_H),
        ),
        None => (POPUP_W, POPUP_H),
    };
    let w = want_w.min((cw - 2.0 * POPUP_MARGIN).max(1.0));
    let h = want_h.min((ch - 2.0 * POPUP_MARGIN).max(1.0));
    let lowest = (cx + cw - w - POPUP_MARGIN).max(cx + POPUP_MARGIN);
    let left = (anchor_right - w).clamp(cx + POPUP_MARGIN, lowest);
    [left, cy + POPUP_MARGIN, w, h]
}

impl Browser {
    /// Opens the popup of an extension page under the toolbar button whose right edge is `anchor_css_right`
    /// (CSS pixels, as the sidebar reports them). Opening one replaces the other.
    pub(super) fn open_ext_popup(&mut self, url: &str, anchor_css_right: f64) {
        self.ext_popup_epoch += 1;
        if !is_extension_page(url) || !anchor_css_right.is_finite() {
            return self.popup_not_open();
        }
        let url = crate::extensions::with_real_id(url);
        let anchor_right = anchor_css_right * self.ui_zoom();
        self.open_popup_at(&url, anchor_right, 0);
    }

    /// Opens the popup page at a window position (`anchor_right` in window pixels). It is created hidden, and
    /// shown once its page has loaded, so no blank view or error page reaches the screen.
    fn open_popup_at(&mut self, url: &str, anchor_right: f64, attempt: u8) {
        // A popup that was open is replaced: the sidebar already knows about the new one.
        self.ext_popup = None;
        // The extension is loaded in each profile's browser environment: use the visible tab's profile.
        let profile = self
            .visible
            .as_ref()
            .and_then(|id| self.tabs.iter().find(|t| &t.id == id))
            .map(|t| t.profile_id.clone())
            .or_else(|| self.p.profiles.first().map(|p| p.id.clone()));
        let Some(profile) = profile else {
            return self.popup_not_open();
        };
        let [x, y, w, h] = popup_box(self.content_box(), anchor_right, None);
        let dir = self.root.join("profiles").join(&profile);
        let proxy = self.proxy.clone();
        let size_proxy = self.proxy.clone();
        let ctx = self
            .contexts
            .entry(profile)
            .or_insert_with(|| WebContext::new(Some(dir)));
        let builder = WebViewBuilder::new_with_web_context(ctx)
            .with_bounds(rect(x, y, w, h))
            .with_visible(false)
            .with_devtools(false)
            .with_url(url)
            .with_initialization_script(POPUP_SIZE_JS)
            .with_ipc_handler(move |req| {
                if let Some([w, h]) = parse_popup_size(req.body()) {
                    let _ = size_proxy.send_event(UserEvent::ExtPopupSize { w, h });
                }
            })
            .with_new_window_req_handler(move |link, _| {
                // A link the popup opens (its options page, for one) becomes a tab, as in the browser.
                let _ = proxy.send_event(UserEvent::OpenTab { url: link });
                NewWindowResponse::Deny
            });
        #[cfg(windows)]
        let builder = {
            use wry::WebViewBuilderExtWindows;
            builder
                .with_browser_extensions_enabled(true)
                .with_additional_browser_args(WEBVIEW2_BROWSER_ARGS)
        };
        match builder.build_as_child(&self.window) {
            Ok(view) => {
                #[cfg(windows)]
                watch_popup_failure(&view, &self.proxy);
                self.ext_popup = Some(ExtPopup {
                    view,
                    url: url.to_string(),
                    anchor_right,
                    size: None,
                    attempt,
                });
            }
            Err(error) => {
                log::warn!("opening the extension popup failed: {error}");
                self.popup_not_open();
                self.toast("Couldn’t open this extension’s popup.");
            }
        }
    }

    /// Shows the popup once its page is in place, and gives it the keyboard.
    fn show_ext_popup(&self) {
        if let Some(popup) = &self.ext_popup {
            if popup.view.set_visible(true).is_ok() {
                let _ = popup.view.focus();
                // The sidebar's pinned icon stops showing that the popup is on its way.
                self.call_sidebar("__extPopupReady", &Value::Null);
            }
        }
    }

    /// Closes the popup, if one is open, and tells the sidebar so its next click opens a popup again. A retry
    /// that is still waiting is cancelled too.
    pub(super) fn close_ext_popup(&mut self) {
        self.ext_popup_epoch += 1;
        if self.ext_popup.take().is_some() {
            self.popup_not_open();
        }
    }

    /// The sidebar tracks which popup is open: this keeps it in step when none is.
    fn popup_not_open(&self) {
        self.call_sidebar("__extPopupClosed", &Value::Null);
    }

    /// Keeps an open popup under its button after the window or the sidebar changes size, at the size its page
    /// reported.
    pub(super) fn layout_ext_popup(&self) {
        if let Some(popup) = &self.ext_popup {
            let [x, y, w, h] = popup_box(self.content_box(), popup.anchor_right, popup.size);
            let _ = popup.view.set_bounds(rect(x, y, w, h));
        }
    }

    /// The popup's page reported its size: the bubble takes it, and is shown.
    pub(super) fn on_ext_popup_size(&mut self, w: f64, h: f64) {
        if let Some(popup) = self.ext_popup.as_mut() {
            popup.size = Some([w, h]);
        }
        self.layout_ext_popup();
        self.show_ext_popup();
    }

    /// The popup's page loaded: it is shown (unless it was shown already).
    pub(super) fn on_ext_popup_ready(&mut self) {
        self.show_ext_popup();
    }

    /// The popup's page could not load. It is opened again after a short wait; when the last try fails too, it
    /// is closed with a message rather than showing an error page.
    pub(super) fn on_ext_popup_failed(&mut self) {
        let Some(popup) = self.ext_popup.take() else {
            return;
        };
        let Some(&delay) = POPUP_RETRY_DELAYS_MS.get(popup.attempt as usize) else {
            self.popup_not_open();
            self.toast("Couldn’t open this extension’s popup.");
            return;
        };
        log::info!("the extension popup did not load; trying again");
        let proxy = self.proxy.clone();
        let event = UserEvent::ExtPopupRetry {
            url: popup.url,
            anchor_right: popup.anchor_right,
            attempt: popup.attempt + 1,
            epoch: self.ext_popup_epoch,
        };
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(delay));
            let _ = proxy.send_event(event);
        });
    }

    /// The wait after a failed load is over. The popup is opened again, unless it was closed or replaced since.
    pub(super) fn on_ext_popup_retry(
        &mut self,
        url: &str,
        anchor_right: f64,
        attempt: u8,
        epoch: u64,
    ) {
        if epoch != self.ext_popup_epoch {
            return;
        }
        self.open_popup_at(url, anchor_right, attempt);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "abcdefghijklmnopabcdefghijklmnop";
    const CONTENT: [f64; 4] = [300.0, 40.0, 900.0, 700.0];

    #[test]
    fn only_an_extensions_own_pages_are_popups() {
        assert!(is_extension_page(&format!(
            "chrome-extension://{ID}/popup.html"
        )));
        assert!(!is_extension_page(&format!(
            "https://{ID}.example/popup.html"
        )));
        assert!(!is_extension_page(
            "chrome-extension://not-an-id/popup.html"
        ));
        assert!(!is_extension_page("not a url"));
    }

    #[test]
    fn a_popup_reports_its_size_and_nothing_else_counts() {
        assert_eq!(
            parse_popup_size(r#"{"t":"popup_size","w":310,"h":420}"#),
            Some([310.0, 420.0])
        );
        assert_eq!(parse_popup_size(r#"{"t":"other","w":310,"h":420}"#), None);
        assert_eq!(
            parse_popup_size(r#"{"t":"popup_size","w":0,"h":420}"#),
            None
        );
        assert_eq!(parse_popup_size("not json"), None);
    }

    #[test]
    fn without_a_report_the_bubble_has_its_default_size() {
        let [_, _, w, h] = popup_box(CONTENT, 1000.0, None);
        assert_eq!((w, h), (POPUP_W, POPUP_H));
    }

    #[test]
    fn the_bubble_takes_the_size_the_page_reports() {
        let [x, y, w, h] = popup_box(CONTENT, 1000.0, Some([310.0, 420.0]));
        assert_eq!((w, h), (310.0, 420.0));
        assert_eq!(x + w, 1000.0, "its right edge is still the button's");
        assert_eq!(
            y,
            40.0 + POPUP_MARGIN,
            "it starts below the toolbar, never over it"
        );
    }

    #[test]
    fn a_reported_size_is_kept_within_limits() {
        let [_, _, w, h] = popup_box(CONTENT, 1000.0, Some([5.0, 5000.0]));
        assert_eq!((w, h), (POPUP_MIN_W, POPUP_MAX_H));
    }

    #[test]
    fn the_bubble_stays_inside_the_page_area() {
        let [x, _, w, _] = popup_box(CONTENT, 310.0, None);
        assert!(x >= 300.0 + POPUP_MARGIN, "not pushed over the sidebar");
        let [x, _, w2, _] = popup_box(CONTENT, 2000.0, None);
        assert!(
            x + w2 <= 300.0 + 900.0 - POPUP_MARGIN,
            "not pushed past the window"
        );
        assert!(w > 0.0 && w2 > 0.0);
    }

    #[test]
    fn a_tiny_window_still_gives_a_valid_box() {
        let [_, _, w, h] = popup_box([0.0, 0.0, 10.0, 10.0], 5.0, Some([400.0, 400.0]));
        assert!(w >= 1.0 && h >= 1.0);
    }
}
