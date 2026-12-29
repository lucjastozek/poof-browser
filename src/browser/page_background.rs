//! What a page reports about itself, including while it is in the background: media, video,
//! scroll snapshots, live work and picture-in-picture.

use super::*;

/// Longest media title or artist shown in the mini player, in characters.
const MEDIA_TEXT_MAX: usize = 200;
/// Scroll snapshot limits: longest address, most form fields, and the largest scroll offset.
const SNAP_URL_MAX: usize = 2048;
const SNAP_FIELDS_MAX: usize = 200;
const SNAP_Y_MAX: f64 = 1e7;

impl Browser {
    /// The page's media started, paused or stopped: feeds the sidebar's mini player.
    pub(super) fn on_page_media(
        &mut self,
        tab: &str,
        on: bool,
        playing: bool,
        title: String,
        artist: String,
    ) {
        if !self.is_page_tab(tab) {
            return;
        }
        if on {
            let now = (
                playing,
                clip(&title, MEDIA_TEXT_MAX),
                clip(&artist, MEDIA_TEXT_MAX),
            );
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
        if self.media.remove(id).is_some() {
            self.push_state();
        }
        if let Some(wv) = self.tab_webview(id) {
            let _ = wv.evaluate_script("window.__poofMediaClose&&window.__poofMediaClose()");
        }
    }

    /// Mini player button: plays or pauses the media of a tab.
    pub(super) fn media_toggle(&self, id: &str) {
        if let Some(wv) = self.tab_webview(id) {
            let _ = wv.evaluate_script("window.__poofMediaToggle&&window.__poofMediaToggle()");
        }
    }

    /// The user started a video on this page, so it may be popped out when they leave it.
    pub(super) fn on_page_video(&mut self, tab: &str) {
        if !self.is_page_tab(tab) {
            return;
        }
        self.vid_tabs.insert(tab.to_string());
        // Remembered across restarts too: the tab's first page after the browser is reopened counts its video.
        if self.watched_tabs.insert(tab.to_string()) {
            self.save();
        }
    }

    /// The page's scroll position and form values, and whether it holds itself awake (unsent input,
    /// a long scroll).
    pub(super) fn on_page_snap(&mut self, tab: &str, hold: bool, u: String, y: f64, f: Value) {
        if !self.is_page_tab(tab) {
            return;
        }
        if hold {
            self.sleep_hold.insert(tab.to_string());
        } else {
            self.sleep_hold.remove(tab);
        }
        let fields = match f {
            Value::Array(a) if a.len() <= SNAP_FIELDS_MAX => Value::Array(a),
            _ => Value::Array(Vec::new()),
        };
        let empty = matches!(&fields, Value::Array(a) if a.is_empty());
        let y = if y.is_finite() {
            y.clamp(0.0, SNAP_Y_MAX)
        } else {
            0.0
        };
        if u.len() > SNAP_URL_MAX || (empty && y < 1.0) {
            self.sleep_snaps.remove(tab);
        } else {
            self.sleep_snaps
                .insert(tab.to_string(), SleepSnap { url: u, y, fields });
        }
    }

    /// The page started or stopped live capture or a call. Such a tab keeps its WebView.
    pub(super) fn on_page_live(&mut self, tab: &str, on: bool) {
        if !self.is_page_tab(tab) {
            return;
        }
        if !on {
            self.live_tabs.remove(tab);
            return;
        }
        self.live_tabs.insert(tab.to_string());
        self.restore_memory_level(tab);
    }

    /// The page opened or closed a Picture-in-Picture window.
    pub(super) fn on_page_pip(&mut self, tab: &str, active: bool) {
        if !self.is_page_tab(tab) {
            return;
        }
        if !active {
            self.pip_tabs.remove(tab);
            return;
        }
        self.pip_tabs.insert(tab.to_string());
        // A PIP window keeps playing, so the page gets its normal memory budget back.
        self.restore_memory_level(tab);
    }

    /// Whether `tab` is an id a page may report: not the sidebar's empty id, and an open tab.
    fn is_page_tab(&self, tab: &str) -> bool {
        !tab.is_empty() && self.tabs.iter().any(|t| t.id == tab)
    }

    /// Gives a tab that was put on the low memory target its normal memory budget back.
    fn restore_memory_level(&mut self, tab: &str) {
        if self.low_mem.remove(tab) {
            if let Some(wv) = self.tab_webview(tab) {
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
