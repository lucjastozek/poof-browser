//! Importing from Arc. The files are read on a background thread (`crate::import`), and the
//! result is applied on the main thread (see `arc_import_apply.rs`).

use super::*;
use crate::import::{self, ArcImport, ArcOptions};

impl Browser {
    pub(super) fn start_arc_import(&mut self, spaces: bool, passwords: bool) {
        if !spaces && !passwords {
            self.report_import(false, "Choose what to import.");
            return;
        }
        self.start_import(move || import::import_arc(ArcOptions { spaces, passwords }));
    }

    pub(super) fn start_chrome_import(&mut self) {
        self.start_import(import::import_chrome);
    }

    /// Reads a browser's data on a background thread; the result comes back as `ImportDone`.
    fn start_import(&mut self, read: impl FnOnce() -> anyhow::Result<ArcImport> + Send + 'static) {
        if self.importing {
            return;
        }
        self.importing = true;
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let read = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                read().map_err(|e| format!("{e:#}"))
            }));
            let result = read
                .unwrap_or_else(|_| Err("Reading the browser's data failed unexpectedly.".into()));
            let _ = proxy.send_event(UserEvent::ImportDone(Box::new(result)));
        });
    }

    pub(super) fn finish_arc_import(&mut self, result: Result<ArcImport, String>) {
        self.importing = false;
        match result {
            Ok(data) => {
                let message = self.apply_arc_import(data);
                self.report_import(true, &message);
            }
            Err(message) => self.report_import(false, &message),
        }
    }

    fn report_import(&self, ok: bool, message: &str) {
        self.call_sidebar("__importFinished", &json!({ "ok": ok, "message": message }));
    }
}
