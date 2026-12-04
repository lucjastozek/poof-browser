//! Interface scale, per-site page zoom and the reading view.
//!
//! The sidebar WebView covers the whole window, so its WebView2 zoom factor scales every CSS
//! pixel of the chrome. Native layout (`INSET`, `TOPBAR_H`, the sidebar width) is multiplied by
//! the same factor so the page views still line up with it.

use super::*;
use crate::state::{clamp_ui_scale, storable_zoom, SITE_ZOOM_SITES_MAX};

/// Reader script: a function expression taking the preferences; calling it twice closes the view.
const READER_JS: &str = include_str!("js/reader.js");

impl Browser {
    /// Interface scale as a factor (1.0 = designed size).
    pub(super) fn ui_zoom(&self) -> f64 {
        f64::from(self.p.ui_scale) / 100.0
    }

    pub(super) fn inset(&self) -> f64 {
        INSET * self.ui_zoom()
    }

    pub(super) fn topbar_h(&self) -> f64 {
        TOPBAR_H * self.ui_zoom()
    }

    /// Applies the saved interface scale to the sidebar WebView.
    pub(super) fn apply_ui_scale(&self) {
        if let Err(error) = self.sidebar.zoom(self.ui_zoom()) {
            log::warn!("setting the interface scale failed: {error}");
        }
    }

    pub(super) fn set_ui_scale(&mut self, percent: u32) {
        let percent = clamp_ui_scale(percent);
        if percent == self.p.ui_scale {
            return;
        }
        self.p.ui_scale = percent;
        self.apply_ui_scale();
        self.save();
        self.relayout();
    }

    /// The saved zoom of the tab's site, or 100%.
    pub(super) fn site_zoom_of(&self, host: &str) -> f64 {
        self.p.site_zoom.get(host).copied().unwrap_or(1.0)
    }

    /// Puts the saved zoom of the tab's site on its WebView (navigation, wake-up, new WebView).
    pub(super) fn apply_site_zoom(&self, tab: &str) {
        let Some(t) = self.tabs.iter().find(|t| t.id == tab) else {
            return;
        };
        let (Some(wv), host) = (t.webview.as_ref(), display_host(t)) else {
            return;
        };
        if let Err(error) = wv.zoom(self.site_zoom_of(&host)) {
            log::warn!("restoring site zoom failed: {error}");
        }
    }

    /// The user zoomed a page (Ctrl+wheel, Ctrl +/-, pinch): remember it for the site.
    pub(super) fn on_zoom_changed(&mut self, tab: &str, factor: f64) {
        let Some(host) = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .map(display_host)
            .filter(|h| !h.is_empty())
        else {
            return;
        };
        let stored = storable_zoom(factor);
        if stored == self.p.site_zoom.get(&host).copied() {
            return;
        }
        match stored {
            Some(z) => {
                self.p.site_zoom.insert(host.clone(), z);
                while self.p.site_zoom.len() > SITE_ZOOM_SITES_MAX {
                    let Some(old) = self.p.site_zoom.keys().find(|k| **k != host).cloned() else {
                        break;
                    };
                    self.p.site_zoom.remove(&old);
                }
            }
            None => {
                self.p.site_zoom.remove(&host);
            }
        }
        self.save();
        self.push_state();
    }

    pub(super) fn clear_site_zoom(&mut self, host: Option<&str>) {
        match host {
            Some(h) => {
                self.p.site_zoom.remove(h);
            }
            None => self.p.site_zoom.clear(),
        }
        let ids: Vec<String> = self.tabs.iter().map(|t| t.id.clone()).collect();
        for id in ids {
            self.apply_site_zoom(&id);
        }
        self.save();
        self.push_state();
    }

    /// Shows or hides the text-only reading view on the visible page.
    pub(super) fn toggle_reading_view(&mut self) {
        if self.overlay || self.visible.is_none() {
            return;
        }
        let theme = match self.p.theme.as_str() {
            "light" | "dark" => self.p.theme.as_str(),
            _ => "system",
        };
        let prefs = json!({
            "font": self.p.reading.font,
            "size": self.p.reading.size,
            "spacing": self.p.reading.spacing,
            "width": self.p.reading.width,
            "theme": theme,
            "contrast": self.p.high_contrast,
        });
        self.eval_visible(&call_script(READER_JS, prefs));
        if let Some(tab) = self.visible.clone() {
            self.focus_tab(&tab);
        }
    }

    /// Closes the reader when Escape is handled by the sidebar instead of the page.
    pub(super) fn close_reading_view(&self) {
        self.eval_visible("document.getElementById('__poof_reader')?.__close()");
    }
}

/// The host a tab's zoom belongs to: the last host seen, else the one in its address.
pub(super) fn display_host(t: &Tab) -> String {
    if !t.host.is_empty() {
        return t.host.clone();
    }
    url::Url::parse(&t.url)
        .ok()
        .and_then(|u| {
            u.host_str()
                .map(|h| h.trim_start_matches("www.").to_string())
        })
        .unwrap_or_default()
}
