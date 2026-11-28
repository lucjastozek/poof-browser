//! The opt-in file watcher behind "reload Dev tabs when files change".
//!
//! The operating system reports changes (no polling). A helper thread waits for the first one,
//! lets a burst of saves settle, then wakes the main loop once. Dropping the watcher stops it.

use super::*;
use notify::{EventKind, RecursiveMode, Watcher};
use std::sync::mpsc;

/// How long the folder must stay quiet before the tabs reload.
const SETTLE: Duration = Duration::from_millis(300);
/// Folders whose churn (installs, builds, history) never means "the page changed".
const IGNORED: &[&str] = &["node_modules", ".git", "target", ".cache", ".turbo"];

pub(super) struct DevWatcher {
    _watcher: notify::RecommendedWatcher,
}

fn is_relevant(event: &notify::Event) -> bool {
    matches!(
        event.kind,
        EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)
    ) && event.paths.iter().any(|p| {
        !p.components()
            .any(|c| IGNORED.iter().any(|i| c.as_os_str() == *i))
    })
}

/// Starts watching `folder`; `None` (and a log line) when the system refuses.
pub(super) fn start(folder: &Path, proxy: EventLoopProxy<UserEvent>) -> Option<DevWatcher> {
    let (tx, rx) = mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if res.is_ok_and(|e| is_relevant(&e)) {
            let _ = tx.send(());
        }
    })
    .map_err(|e| log::warn!("could not create the file watcher: {e}"))
    .ok()?;
    watcher
        .watch(folder, RecursiveMode::Recursive)
        .map_err(|e| log::warn!("could not watch {}: {e}", folder.display()))
        .ok()?;
    std::thread::spawn(move || {
        // Ends when the watcher (and with it the sender) is dropped.
        while rx.recv().is_ok() {
            while rx.recv_timeout(SETTLE).is_ok() {}
            if proxy.send_event(UserEvent::DevFilesChanged).is_err() {
                break;
            }
        }
    });
    Some(DevWatcher { _watcher: watcher })
}
