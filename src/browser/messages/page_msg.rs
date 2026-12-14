//! What a page tells native code (`PageMsg`), as the injected scripts send it.

use super::*;

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub(in crate::browser) enum PageMsg {
    Meta {
        u: Option<String>,
    },
    Favicon {
        f: Option<String>,
    },
    Fullscreen {
        active: bool,
    },
    /// The page has a visible password field.
    PwForm,
    /// The user submitted a login. UNTRUSTED values; the site comes from the tab, not the page.
    PwSubmit {
        u: String,
        p: String,
    },
    /// The page's WebView took keyboard focus (used to track the active split pane).
    Focus,
    /// A video was started by the user on this page, so auto-PIP may apply when leaving it.
    Vid,
    /// The page started / stopped showing a Picture-in-Picture window.
    Pip {
        active: bool,
    },
    /// Boost picker result. UNTRUSTED: only a selector; the site comes from the tab.
    BoostZap {
        s: String,
    },
    /// The page loaded and wants the JavaScript of its site's boosts run.
    BoostRun,
    /// The page's current media element started, paused or ended. UNTRUSTED: text is clipped.
    Media {
        on: bool,
        #[serde(default)]
        playing: bool,
        #[serde(default)]
        title: String,
        #[serde(default)]
        artist: String,
    },
    /// Alt+click on a link while Peek is on. UNTRUSTED: checked like any address.
    Peek {
        u: String,
    },
    /// The "Add to poof" button of a Web Store page was clicked. The extension is the one of the
    /// tab's own address, never one the message names.
    StoreInstall,
    /// A click on the dimmed page behind the peek overlay.
    PeekClose,
    /// The page started / stopped live capture or a call (see `js/live.js`).
    Live {
        on: bool,
    },
    /// Problem count of the page (see `js/problems.js`). UNTRUSTED: clamped.
    Problems {
        #[serde(default)]
        c: u32,
    },
    /// Sleep guard report (see `js/sleep-guard.js`). UNTRUSTED: sizes are clipped.
    Snap {
        hold: bool,
        #[serde(default)]
        u: String,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        f: Value,
    },
    /// Internal (empty tab id only): open a link in a background tab (Ctrl/middle click).
    #[serde(rename = "open_background")]
    OpenBackground {
        u: String,
    },
    /// Internal (empty tab id only): native code listed a right-click menu for `tab`; show it.
    #[serde(rename = "ctx_open")]
    CtxOpen {
        tab: String,
        items: Value,
        x: f64,
        y: f64,
        /// The link or image under the pointer, for the "Copy as" entries.
        #[serde(default)]
        u: String,
    },
    /// The right-click menu's choice (`id` 0 = dismissed). UNTRUSTED: only counts with the menu's
    /// one-time token `n`, and only from the tab it belongs to.
    #[serde(rename = "ctx_pick")]
    CtxPick {
        n: String,
        id: i32,
        /// "Copy as" entries (`id` -5): the text to copy and its name for the toast.
        #[serde(default)]
        c: String,
        #[serde(default)]
        l: String,
    },
    /// Internal (empty tab id only): re-run the layout once the window has settled.
    #[serde(rename = "relayout")]
    Relayout,
    /// The capture overlay's choice. UNTRUSTED: only counts with the capture's one-time token `n`.
    /// A width of 0 means it was cancelled.
    Capture {
        n: String,
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        w: f64,
        #[serde(default)]
        h: f64,
        #[serde(default)]
        d: f64,
        /// Local time for the file name, e.g. "2026-11-27 at 14.03.22".
        #[serde(default)]
        s: String,
        /// Device frame ("none", "phone", "browser"), destination ("save", "copy", "both") and
        /// padding around an element, as picked in the overlay.
        #[serde(default)]
        f: String,
        #[serde(default)]
        dst: String,
        #[serde(default)]
        pad: f64,
    },
}
