//! Whether a tab's page is loading. WebView2's load events (through wry) say when a page starts and when it
//! finishes; the sidebar shows it on the address bar, the reload button and the tab. A navigation the browser
//! refuses, or that becomes a download, ends the load in its tab too.

use super::*;

impl Browser {
    /// Records whether a tab's page is loading, and tells the sidebar. Loads start and finish in bursts, so the
    /// sidebar is told no more often than its other updates.
    pub(super) fn set_tab_loading(&mut self, tab: &str, loading: bool) {
        if loading {
            super::quiet_failures::forget(tab);
        }
        let Some(t) = self.tabs.iter_mut().find(|t| t.id == tab) else {
            return;
        };
        if t.loading == loading {
            return;
        }
        t.loading = loading;
        if self.last_push.get().elapsed() >= STATE_MIN_INTERVAL {
            self.push_state();
        } else {
            self.state_dirty.set(true);
        }
        self.refresh_load_bar();
    }

    /// Stops the page loading in the visible tab. The tab is not loading after this, whatever WebView2 reports
    /// about the cancelled load.
    pub(super) fn stop_loading(&mut self) {
        let Some(id) = self.visible.clone() else {
            return;
        };
        if let Some(wv) = self.visible_webview() {
            // The page the user stopped reports a failed load: that is not an error to show.
            super::quiet_failures::expect_failure(&id, None);
            // window.stop() ends the document's own loading, and a navigation not yet started is cancelled with it.
            let _ = wv.evaluate_script("window.stop()");
        }
        self.set_tab_loading(&id, false);
    }
}
