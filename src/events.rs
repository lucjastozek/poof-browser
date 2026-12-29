//! Messages that wake the event loop from webview callback threads.

use crate::state::DownloadStatus;
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;
use std::sync::Arc;

/// A top-level navigation that failed, as WebView2 reported it. Sent once the failure has settled
/// (see `browser/error_page.rs`), so the event loop decides whether its tab shows an error page.
pub struct FailedNavigation {
    pub tab: String,
    /// WebView2's id of the navigation that failed.
    pub navigation: u64,
    /// The newest navigation id of the tab, written by the navigation-start handler.
    pub latest: Arc<AtomicU64>,
    /// WebView2's web error status (0 when unknown).
    pub web_error: i32,
    /// The HTTP status of the response, or 0 when there was none.
    pub http_status: i32,
    /// The address the navigation was going to.
    pub address: String,
}

/// Everything that can wake the event loop from a webview callback thread.
pub enum UserEvent {
    /// Raw JSON command from the (trusted) sidebar UI.
    Ui(String),
    /// Raw JSON from a content page. UNTRUSTED: validated in browser/page_messages.rs.
    Page {
        tab: String,
        body: String,
    },
    /// A failed navigation has settled: its tab may show an error page (see `FailedNavigation`).
    NavigationSettled(FailedNavigation),
    /// Native WebView2 notification that a page element entered or left fullscreen.
    Fullscreen {
        tab: String,
        active: bool,
    },
    /// Local dev servers found by the probe thread.
    DevServers(Vec<u16>),
    /// The project folder found for the localhost page on `port` (`None`: not found).
    DevProject {
        port: u16,
        folder: Option<PathBuf>,
    },
    /// Files in the project folder changed (debounced by the watcher thread).
    DevFilesChanged,
    /// The user changed a page's zoom (reported by WebView2, Windows only).
    Zoom {
        tab: String,
        factor: f64,
    },
    Title {
        tab: String,
        title: String,
    },
    /// A keyboard shortcut pressed in a WebView, seen by native code (an empty `tab` is the
    /// sidebar). Never sent for a page's own messages, which could otherwise forge it.
    Shortcut {
        tab: String,
        command: String,
    },
    /// A native Alt-key transition in a WebView; pages cannot forge this input.
    DevToolsAim {
        tab: String,
        active: bool,
    },
    /// A message from the DevTools panel page (`browser/devtools/`).
    DevToolsPanel {
        body: String,
    },
    /// The answer to a DevTools protocol call the panel made.
    DevToolsReply {
        id: u64,
        reply: String,
    },
    /// Protocol events are waiting in the queue for the panel.
    DevToolsEvents,
    OpenTab {
        url: String,
    },
    /// A tab tried to open a PDF; it loads the built-in viewer instead.
    OpenPdf {
        tab: String,
        url: String,
    },
    /// Result of a background extension install (Web Store download).
    ExtResult {
        ok: bool,
        msg: String,
        dir: Option<PathBuf>,
        id: Option<String>,
    },
    /// What a live folder refresh found (or why it failed). `source` says what was fetched, so a
    /// result for a folder edited meanwhile is ignored.
    LiveFolder {
        id: String,
        source: crate::state::LiveSource,
        result: Result<Vec<crate::state::LiveItem>, String>,
    },
    /// Everything read from Arc (or why it failed); applied on the main thread.
    ImportDone(Box<Result<crate::import::ArcImport, String>>),
    /// A WebView2 render process (or the whole browser process of a profile) died.
    TabCrashed {
        tab: String,
        browser: bool,
    },
    /// The result of an update check, automatic or asked for in settings.
    UpdateChecked(crate::updater::Check),
    /// The installer was downloaded and verified.
    UpdateReady(PathBuf),
    UpdateFailed,
    /// The system's answer to "is poof the default browser?", asked on a worker thread.
    DefaultBrowserChecked(crate::default_browser::Status),
    /// PNG of the page behind a full-area view (`None` when capturing failed).
    PageSnapshot(Option<Vec<u8>>),
    /// PNG of a captured area, element or page (`None` when capturing failed).
    CaptureDone(Option<Vec<u8>>),
    /// The system's screenshot tool made a new file.
    SystemScreenshot(PathBuf),
    /// A file download reported by WebView2.
    Download(DownloadEvent),
    /// Another launch handed over a link or file (the address is UNTRUSTED), or just asked
    /// the running browser to come to the front.
    External {
        url: Option<String>,
    },
    /// Files are being dragged over the sidebar (window pixels; `None` = they left).
    FileDrag {
        pos: Option<(i32, i32)>,
    },
    /// Files were dropped on the sidebar. The sidebar says what was under the pointer.
    FileDrop {
        paths: Vec<PathBuf>,
        pos: (i32, i32),
    },
    CloseWindow,
    /// A page asked for a popup window (sign-in, `window.open`); the main thread builds it.
    Popup(PopupRequest),
    /// Opens the mini window (empty address: a quick search). Needs the event-loop target.
    OpenMini {
        url: String,
    },
    /// An extension popup failed to load: it is retried once, then closed with a message.
    ExtPopupFailed,
    /// The popup's page loaded: it is shown.
    ExtPopupReady,
    /// The wait after a failed load is over: the popup is opened again (if it is still wanted).
    ExtPopupRetry {
        url: String,
        anchor_right: f64,
        attempt: u8,
        epoch: u64,
    },
    /// A tab's page started or finished loading (a refused navigation or a download ends it too).
    PageLoading {
        tab: String,
        loading: bool,
    },
    /// The popup's page reports its size (window pixels): the bubble takes it.
    ExtPopupSize {
        w: f64,
        h: f64,
    },
    /// The page tools menu reports its size (its own pixels): its view takes it and is shown.
    ToolsPopoverSize {
        w: f64,
        h: f64,
    },
    /// A row of the page tools menu was picked (`index` counts separators).
    ToolsPopoverPick {
        index: usize,
    },
    /// The page tools menu asked to close (Escape or Tab).
    ToolsPopoverClose,
    /// A button on the link-peek overlay's bar (UNTRUSTED text: matched exactly).
    PeekCmd {
        cmd: String,
    },
    PeekTitle {
        title: String,
    },
    /// A button or drag on a popup window's title bar (UNTRUSTED text: matched exactly).
    PopupCmd {
        window: tao::window::WindowId,
        cmd: String,
    },
    /// The popup's page called `window.close()` (for example after sign-in finished).
    PopupClose {
        window: tao::window::WindowId,
    },
    /// The title of a popup window's page changed.
    PopupTitle {
        window: tao::window::WindowId,
        title: String,
    },
}

/// Wraps a WebView2 COM object so it can cross to the main thread. WebView2 objects are agile
/// and are only used by the thread that receives them.
#[cfg(windows)]
pub struct ComSend<T>(pub T);
#[cfg(windows)]
unsafe impl<T> Send for ComSend<T> {}

/// Asks the main thread for a popup window. The page's `NewWindowRequested` event stays deferred
/// until the window is attached.
pub struct PopupRequest {
    /// Content size the page asked for, in logical pixels.
    pub size: Option<(f64, f64)>,
    #[cfg(windows)]
    pub environment:
        ComSend<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment>,
    #[cfg(windows)]
    pub args: ComSend<
        webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NewWindowRequestedEventArgs,
    >,
    #[cfg(windows)]
    pub deferral: ComSend<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Deferral>,
}

/// What WebView2 reports about one download. `id` is chosen by the native hook.
pub enum DownloadEvent {
    Started {
        id: String,
        tab: String,
        url: String,
        path: PathBuf,
        total: u64,
    },
    /// Throttled byte counts of a running download.
    Progress {
        id: String,
        received: u64,
        total: u64,
    },
    /// The download paused, resumed, finished, failed or was cancelled.
    State {
        id: String,
        status: DownloadStatus,
        /// The final file, known once the download completed.
        path: Option<PathBuf>,
        received: u64,
        total: u64,
    },
}
