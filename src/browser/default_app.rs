//! "Make poof the default browser": the setting in the sidebar and its status.
//!
//! Asking the system is slow (registry and `xdg-settings` calls), so it runs on a worker thread and
//! the answer comes back as `UserEvent::DefaultBrowserChecked`. The status is asked again whenever
//! the main window regains focus while settings is open, because the user usually just came back
//! from the system's Default apps page.

use super::*;

impl Browser {
    /// Asks the system whether poof is the default browser, without waiting for the answer.
    pub(super) fn check_default_browser(&self) {
        default_browser::spawn_status(self.proxy.clone());
    }

    /// Sends the system's answer to the settings view.
    pub(super) fn push_default_browser_status(&self, status: default_browser::Status) {
        let payload = json!({ "supported": status.supported, "is_default": status.is_default });
        let _ = self.sidebar.evaluate_script(&format!(
            "window.__setDefaultBrowser&&window.__setDefaultBrowser({payload})"
        ));
    }

    /// The main window came back to the front. While an overlay (settings) is open, the status is
    /// asked again, so a change made in the system's settings shows at once.
    pub(crate) fn on_main_focus(&self) {
        if self.overlay {
            self.check_default_browser();
        }
    }

    /// Registers poof with the system and starts (or finishes) making it the default.
    pub(super) fn set_default_browser(&self) {
        match default_browser::make_default() {
            Ok(default_browser::Outcome::Done) => self.toast("poof is now your default browser."),
            Ok(default_browser::Outcome::ConfirmInSystemSettings) => {
                self.toast("Choose poof in the settings window that just opened.")
            }
            Err(error) => {
                log::warn!("setting the default browser failed: {error:#}");
                self.toast("Couldn’t set poof as the default browser.");
            }
        }
        self.check_default_browser();
    }
}
