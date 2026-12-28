//! WebView2 download hooks (Windows only; elsewhere downloads are not tracked).
//!
//! Each download is reported to the main loop (start, throttled progress, end). Its live
//! operation stays in a thread-local registry, because WebView2 calls back on the event-loop thread.

use super::*;

/// What the sidebar asked to do with a running download.
#[derive(Clone, Copy)]
pub(super) enum DownloadControl {
    Pause,
    Resume,
    Cancel,
    /// Drop our handle without touching the download (its WebView is gone).
    Forget,
}

#[cfg(windows)]
mod windows_impl;

#[cfg(windows)]
pub(super) use windows_impl::{control_download, watch_downloads};

/// Without WebView2 there is nothing to hook.
#[cfg(not(windows))]
pub(super) fn watch_downloads(_wv: &WebView, _proxy: &EventLoopProxy<UserEvent>, _tab: &str) {}

#[cfg(not(windows))]
pub(super) fn control_download(_id: &str, _action: DownloadControl) -> bool {
    false
}
