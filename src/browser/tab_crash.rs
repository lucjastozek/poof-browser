//! Crash recovery: a dead renderer or browser process gets its tab's WebView created again.

use super::*;

/// Crashes of one tab, closer together than `CRASH_WINDOW`, after which it is left alone.
const CRASH_RELOAD_LIMIT: u32 = 3;
/// Crashes further apart than this start a new count, so only a crash loop stops recovery.
const CRASH_WINDOW: Duration = Duration::from_secs(30);

impl Browser {
    /// Recreates the WebView of a tab whose renderer died, or of every tab of a profile whose
    /// browser process died.
    pub(super) fn recover_tab(&mut self, tab: &str, browser_died: bool) {
        let Some(profile) = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .map(|t| t.profile_id.clone())
        else {
            return;
        };
        if self.split.is_some() && (browser_died || self.split_has(tab)) {
            self.close_split();
        }
        if !self.record_crash(tab) {
            self.toast("This page keeps crashing, so it was not reloaded again.");
            return;
        }
        let victims = self.crash_victims(tab, &profile, browser_died);
        if victims.is_empty() {
            return;
        }
        let revive = self.unload_crashed(&victims, &profile, browser_died);
        if let Some(id) = revive {
            if let Err(e) = self.activate(&id) {
                log::error!("could not recover crashed tab: {e:#}");
            }
        }
        self.toast("A page crashed and was reloaded.");
    }

    /// Counts a crash of `tab`. False once it has crashed too often within the window.
    fn record_crash(&mut self, tab: &str) -> bool {
        let now = Instant::now();
        let entry = self.crashes.entry(tab.to_string()).or_insert((now, 0));
        if now.duration_since(entry.0) > CRASH_WINDOW {
            *entry = (now, 0);
        }
        entry.1 += 1;
        entry.1 <= CRASH_RELOAD_LIMIT
    }

    /// The tabs that lose their WebView: the crashed one, or every tab of its profile when the
    /// browser process died.
    fn crash_victims(&self, tab: &str, profile: &str, browser_died: bool) -> Vec<usize> {
        self.tabs
            .iter()
            .enumerate()
            .filter(|(_, t)| {
                t.webview.is_some()
                    && if browser_died {
                        t.profile_id == profile
                    } else {
                        t.id == tab
                    }
            })
            .map(|(i, _)| i)
            .collect()
    }

    /// Drops the WebViews of `victims`. Returns the visible tab when it was one of them, so the
    /// caller can show it again.
    fn unload_crashed(
        &mut self,
        victims: &[usize],
        profile: &str,
        browser_died: bool,
    ) -> Option<String> {
        let visible_hit = self
            .visible
            .as_deref()
            .is_some_and(|v| victims.iter().any(|&i| self.tabs[i].id == v));
        if visible_hit {
            if self.devtools_open {
                self.close_devtools();
            }
            self.leave_fullscreen();
        }
        let revive = if visible_hit {
            self.visible.take()
        } else {
            None
        };
        for &i in victims {
            self.tabs[i].webview = None;
        }
        if browser_died {
            // The profile's environment is gone, so extensions must be loaded again.
            self.ext_done.remove(profile);
        }
        revive
    }
}
