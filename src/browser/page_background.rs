//! What a page reports about itself while it may be in the background: media, video, scroll snapshots, live work and picture-in-picture.

use super::*;

impl Browser {
    /// The user started a video on this page, so it may be popped out when they leave it.
    /// The page's media started, paused or stopped: feeds the sidebar's mini player.
    pub(super) fn on_page_media(
        &mut self,
        tab: &str,
        on: bool,
        playing: bool,
        title: String,
        artist: String,
    ) {
        if tab.is_empty() || !self.tabs.iter().any(|t| t.id == tab) {
            return;
        }
        if on {
            let now = (playing, clip(&title, 200), clip(&artist, 200));
            if self.media.get(tab) != Some(&now) {
                self.state_dirty.set(true);
            }
            self.media.insert(tab.to_string(), now);
        } else if self.media.remove(tab).is_some() {
            self.state_dirty.set(true);
        }
    }

    /// Mini player close button: pauses the tab's media and takes its row away. The row comes back
    /// only when that tab's media starts playing again.
    pub(super) fn media_close(&mut self, id: &str) {
        if self.pip_card.as_deref() == Some(id) {
            self.end_pip();
        }
        if self.media.remove(id).is_some() {
            self.push_state();
        }
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        {
            let _ = wv.evaluate_script("window.__poofMediaClose&&window.__poofMediaClose()");
        }
    }

    /// Mini player button: plays or pauses the media of a tab.
    pub(super) fn media_toggle(&self, id: &str) {
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        {
            let _ = wv.evaluate_script("window.__poofMediaToggle&&window.__poofMediaToggle()");
        }
    }

    pub(super) fn on_page_video(&mut self, tab: &str) {
        if !tab.is_empty() && self.tabs.iter().any(|t| t.id == tab) {
            self.vid_tabs.insert(tab.to_string());
        }
    }

    /// The page opened or closed a Picture-in-Picture window.
    /// The page reported unsent input / a long scroll, plus its scroll and form snapshot.
    pub(super) fn on_page_snap(&mut self, tab: &str, hold: bool, u: String, y: f64, f: Value) {
        if tab.is_empty() || !self.tabs.iter().any(|t| t.id == tab) {
            return;
        }
        if hold {
            self.sleep_hold.insert(tab.to_string());
        } else {
            self.sleep_hold.remove(tab);
        }
        let fields = match f {
            Value::Array(a) if a.len() <= 200 => Value::Array(a),
            _ => Value::Array(Vec::new()),
        };
        let empty = matches!(&fields, Value::Array(a) if a.is_empty());
        let y = if y.is_finite() {
            y.clamp(0.0, 1e7)
        } else {
            0.0
        };
        if u.len() > 2048 || (empty && y < 1.0) {
            self.sleep_snaps.remove(tab);
        } else {
            self.sleep_snaps
                .insert(tab.to_string(), SleepSnap { url: u, y, fields });
        }
    }

    /// The page started or stopped live capture / a call; such a tab keeps its WebView.
    pub(super) fn on_page_live(&mut self, tab: &str, on: bool) {
        if tab.is_empty() || !self.tabs.iter().any(|t| t.id == tab) {
            return;
        }
        if !on {
            self.live_tabs.remove(tab);
            return;
        }
        self.live_tabs.insert(tab.to_string());
        if self.low_mem.remove(tab) {
            if let Some(wv) = self
                .tabs
                .iter()
                .find(|t| t.id == tab)
                .and_then(|t| t.webview.as_ref())
            {
                set_memory_level(wv, false);
            }
        }
    }

    pub(super) fn on_page_pip(&mut self, tab: &str, active: bool) {
        if tab.is_empty() || !self.tabs.iter().any(|t| t.id == tab) {
            return;
        }
        if !active {
            self.pip_tabs.remove(tab);
            return;
        }
        self.pip_tabs.insert(tab.to_string());
        // A PIP window keeps playing; give the page its normal memory budget.
        if self.low_mem.remove(tab) {
            if let Some(wv) = self
                .tabs
                .iter()
                .find(|t| t.id == tab)
                .and_then(|t| t.webview.as_ref())
            {
                set_memory_level(wv, false);
            }
        }
    }

    /// The page took keyboard focus: if it is a split pane, make it the active one.
    pub(super) fn on_page_focus(&mut self, tab: &str) {
        // A click on the page closes an open extension popup or page tools menu.
        self.close_ext_popup();
        self.close_tools_popover();
        if self.split_has(tab) && self.visible.as_deref() != Some(tab) {
            let id = tab.to_string();
            if let Err(e) = self.focus_split_pane(&id) {
                log::error!("{e:#}");
            }
        }
    }
}
