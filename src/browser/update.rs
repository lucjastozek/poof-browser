//! The "update available" prompt, the update checker's status for the settings view, and what
//! follows from the user's answer.

use super::*;

/// What the settings view shows about update checks.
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
    /// when the browser closes.
    pub(super) fn answer_update(&mut self, now: bool) {
        let Some(update) = self.offered_update.take() else {
            return;
        };
        self.update_now = now;
        if now {
            self.toast("Downloading the update…");
        }
        updater::spawn_download(update, self.root.clone(), self.proxy.clone());
        self.push_update_offer();
    }

    pub(super) fn on_update_ready(&mut self, installer: PathBuf) {
        self.pending_update = Some(installer);
        if self.update_now {
            // `shutdown` saves everything, then starts the installer and the new version.
            let _ = self.proxy.send_event(UserEvent::CloseWindow);
        }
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
    /// check is already running.
    pub(super) fn check_for_updates(&mut self) {
        if matches!(
            self.update_status,
            UpdateStatus::Off | UpdateStatus::Checking
        ) {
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
}
