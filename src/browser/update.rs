//! The "update available" prompt, the update checker's status for the settings view, and what
//! follows from the user's answer.

use super::*;

/// What the settings view shows about updates.
#[derive(Clone, Debug, PartialEq)]
pub(super) enum UpdateStatus {
    /// Updates are not available in this build.
    Off,
    /// The first check has not finished yet.
    Checking,
    UpToDate {
        checked_at: u64,
    },
    Available {
        version: String,
        checked_at: u64,
    },
    Failed {
        checked_at: u64,
    },
    /// The user chose to update, and the installer is downloading in the background.
    Downloading {
        version: String,
    },
    /// The installer is verified. It installs when poof closes, or at once on "Restart now".
    Ready {
        version: String,
    },
    /// The download failed. "Try again" checks once more and offers the update again.
    DownloadFailed {
        version: String,
    },
}

impl UpdateStatus {
    pub(super) fn initial() -> Self {
        if updater::enabled() {
            Self::Checking
        } else {
            Self::Off
        }
    }

    /// Wire format read by `ui/scripts/views/update-status.js`. Times are milliseconds since the
    /// Unix epoch.
    pub(super) fn to_json(&self) -> Value {
        match self {
            Self::Off => json!({ "state": "off" }),
            Self::Checking => json!({ "state": "checking" }),
            Self::UpToDate { checked_at } => {
                json!({ "state": "up_to_date", "checked_at": checked_at })
            }
            Self::Available {
                version,
                checked_at,
            } => json!({ "state": "available", "version": version, "checked_at": checked_at }),
            Self::Failed { checked_at } => json!({ "state": "failed", "checked_at": checked_at }),
            Self::Downloading { version } => json!({ "state": "downloading", "version": version }),
            Self::Ready { version } => json!({ "state": "ready", "version": version }),
            Self::DownloadFailed { version } => {
                json!({ "state": "download_failed", "version": version })
            }
        }
    }

    /// A manual check is pointless now: the updates are off, one is running, or an update is
    /// already downloaded or downloading and waiting for its answer.
    fn checks_are_paused(&self) -> bool {
        matches!(
            self,
            Self::Off | Self::Checking | Self::Downloading { .. } | Self::Ready { .. }
        )
    }

    /// The version being downloaded, if a download is running.
    fn downloading_version(&self) -> Option<String> {
        match self {
            Self::Downloading { version } => Some(version.clone()),
            _ => None,
        }
    }
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

impl Browser {
    /// Shows (or, with nothing pending, hides) the update card in the sidebar.
    pub(super) fn push_update_offer(&self) {
        let offer = match &self.offered_update {
            Some(update) => json!({ "version": update.version.to_string() }),
            None => Value::Null,
        };
        self.call_sidebar("__updateOffer", &offer);
    }

    /// "Update now" downloads, installs and restarts; "Later" downloads quietly and installs
    /// when the browser closes. Either way the settings view shows the download.
    pub(super) fn answer_update(&mut self, now: bool) {
        let Some(update) = self.offered_update.take() else {
            return;
        };
        self.update_now = now;
        if now {
            self.toast("Downloading the update…");
        }
        self.update_status = UpdateStatus::Downloading {
            version: update.version.to_string(),
        };
        updater::spawn_download(update, self.root.clone(), self.proxy.clone());
        self.push_update_offer();
        self.push_update_status();
    }

    pub(super) fn on_update_ready(&mut self, installer: PathBuf) {
        self.pending_update = Some(installer);
        if let Some(version) = self.update_status.downloading_version() {
            self.update_status = UpdateStatus::Ready { version };
        }
        self.push_update_status();
        if self.update_now {
            // `shutdown` saves everything, then starts the installer and the new version.
            let _ = self.proxy.send_event(UserEvent::CloseWindow);
        }
    }

    /// The download failed: the settings view says so, and "Try again" offers it once more.
    pub(super) fn on_update_failed(&mut self) {
        self.update_now = false;
        if let Some(version) = self.update_status.downloading_version() {
            self.update_status = UpdateStatus::DownloadFailed { version };
        }
        self.push_update_status();
        self.toast("Couldn’t download the update. Try again in settings.");
    }

    /// "Restart now" in settings, once the update is ready: poof closes, the installer runs and
    /// the new version starts. Nothing happens before the download is ready.
    pub(super) fn restart_for_update(&mut self) {
        if self.pending_update.is_none() {
            return;
        }
        self.update_now = true;
        let _ = self.proxy.send_event(UserEvent::CloseWindow);
    }

    /// Sends the installed version and the update checker's status to the settings view.
    pub(super) fn push_update_status(&self) {
        let payload = json!({
            "version": env!("CARGO_PKG_VERSION"),
            "status": self.update_status.to_json(),
        });
        self.call_sidebar("__setUpdateStatus", &payload);
    }

    /// "Check for updates" in settings: one check now, unless the browser is not checking or a
    /// check is already running, or an update is already in hand.
    pub(super) fn check_for_updates(&mut self) {
        if self.update_status.checks_are_paused() {
            self.push_update_status();
            return;
        }
        self.update_status = UpdateStatus::Checking;
        self.push_update_status();
        updater::spawn_manual_check(self.proxy.clone());
    }

    /// Records the result of a check, automatic or from settings, and offers the update if one
    /// was found.
    pub(super) fn on_update_checked(&mut self, check: updater::Check) {
        let checked_at = now_millis();
        self.update_status = match &check {
            updater::Check::UpToDate => UpdateStatus::UpToDate { checked_at },
            updater::Check::Available(update) => UpdateStatus::Available {
                version: update.version.to_string(),
                checked_at,
            },
            updater::Check::Failed => UpdateStatus::Failed { checked_at },
        };
        if let updater::Check::Available(update) = check {
            self.offered_update = Some(update);
            self.push_update_offer();
        }
        self.push_update_status();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_available_update_reports_its_version_and_time() {
        let status = UpdateStatus::Available {
            version: "1.2.0".into(),
            checked_at: 42,
        };
        assert_eq!(
            status.to_json(),
            json!({ "state": "available", "version": "1.2.0", "checked_at": 42 })
        );
    }

    #[test]
    fn a_build_without_updates_never_claims_to_check() {
        assert_eq!(UpdateStatus::Off.to_json(), json!({ "state": "off" }));
    }

    #[test]
    fn a_downloaded_update_says_so() {
        let status = UpdateStatus::Ready {
            version: "1.2.0".into(),
        };
        assert_eq!(
            status.to_json(),
            json!({ "state": "ready", "version": "1.2.0" })
        );
    }

    #[test]
    fn checks_wait_while_an_update_is_in_hand_but_retry_after_a_failure() {
        let downloading = UpdateStatus::Downloading {
            version: "1.2.0".into(),
        };
        assert!(downloading.checks_are_paused());
        let failed = UpdateStatus::DownloadFailed {
            version: "1.2.0".into(),
        };
        assert!(!failed.checks_are_paused());
        assert_eq!(downloading.downloading_version().as_deref(), Some("1.2.0"));
        assert_eq!(failed.downloading_version(), None);
    }
}
