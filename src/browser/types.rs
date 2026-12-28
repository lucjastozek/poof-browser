//! Small data types shared by the browser modules.

use super::*;

pub struct Tab {
    pub id: String,
    pub profile_id: String,
    pub space_id: Option<String>, // None for favorites
    pub folder_id: Option<String>,
    pub kind: Kind,
    pub home: String, // URL a pinned/favorite resets to when closed
    pub url: String,
    pub host: String, // last host seen (for visit stats)
    pub title: String,
    pub custom_title: Option<String>, // set by Rename tab; shown instead of `title`
    pub keep_awake: bool,             // never put to sleep automatically
    pub favicon: Option<String>,
    pub webview: Option<WebView>, // None = not loaded yet (lazy) or put to sleep
    pub loading: bool,            // a page is loading in it (from WebView2's load events)
    pub last_active: SystemTime,
}

/// Where everything goes for the current window / DevTools state.
pub(super) struct Layout {
    pub(super) page: Rect,
    pub(super) tools: Option<Rect>,
    /// [x, y, w, h] of the strip with the DevTools title and close button.
    pub(super) header: Option<[f64; 4]>,
    /// [x, y, w, h] of the resize handle (docked mode only).
    pub(super) handle: Option<[f64; 4]>,
    pub(super) other: Option<Rect>,
    pub(super) split_handle: Option<[f64; 4]>,
    /// Device mode: the area the emulated page may use and the page frame inside it.
    pub(super) device: Option<DeviceChrome>,
}

/// [x, y, w, h] boxes of device mode, in window coordinates.
#[derive(Clone, Copy)]
pub(super) struct DeviceChrome {
    pub(super) area: [f64; 4],
    pub(super) frame: [f64; 4],
}

/// Scroll position and form values of a page, restored when its tab wakes.
pub(super) struct SleepSnap {
    pub(super) url: String,
    pub(super) y: f64,
    pub(super) fields: Value,
}

pub(super) struct Switcher {
    pub(super) ids: Vec<String>,
    pub(super) index: usize,
    /// A sidebar view (new tab bar etc.) was already open when the switcher started.
    pub(super) prev_overlay: bool,
}

#[derive(Clone)]
pub(super) struct Split {
    pub(super) a: String,            // first pane (left / top)
    pub(super) b: String,            // second pane (right / bottom)
    pub(super) stacked: bool,        // true = top/bottom
    pub(super) ratio: f64,           // share of the first pane
    pub(super) prev_collapsed: bool, // sidebar state to restore when leaving split view
}

impl Tab {
    /// A new tab showing `url`, without a WebView yet.
    pub(super) fn new_blank(
        profile_id: String,
        space_id: Option<String>,
        folder_id: Option<String>,
        url: &str,
    ) -> Self {
        Self {
            id: new_id(),
            profile_id,
            space_id,
            kind: Kind::Normal,
            folder_id,
            home: url.to_string(),
            url: url.to_string(),
            host: String::new(),
            title: String::new(),
            custom_title: None,
            keep_awake: false,
            favicon: None,
            webview: None,
            loading: false,
            last_active: SystemTime::now(),
        }
    }

    /// The name the sidebar shows: the user's own name when there is one, else the page title.
    pub(super) fn display_title(&self) -> &str {
        self.custom_title.as_deref().unwrap_or(self.title.as_str())
    }

    /// A copy without a WebView (for undo).
    pub(super) fn snapshot(&self) -> Self {
        Self {
            id: self.id.clone(),
            profile_id: self.profile_id.clone(),
            space_id: self.space_id.clone(),
            folder_id: self.folder_id.clone(),
            kind: self.kind,
            home: self.home.clone(),
            url: self.url.clone(),
            host: self.host.clone(),
            title: self.title.clone(),
            custom_title: self.custom_title.clone(),
            keep_awake: self.keep_awake,
            favicon: self.favicon.clone(),
            webview: None,
            loading: false,
            last_active: self.last_active,
        }
    }

    /// A saved tab, restored without a WebView (it is created when the tab is first shown).
    pub(super) fn from_saved(saved: &Saved) -> Self {
        Self {
            id: saved.id.clone(),
            profile_id: saved.profile_id.clone(),
            space_id: saved.space_id.clone(),
            folder_id: saved.folder_id.clone(),
            kind: saved.kind,
            home: saved.url.clone(),
            url: saved.url.clone(),
            host: String::new(),
            title: saved.title.clone(),
            custom_title: saved.custom_title.clone(),
            keep_awake: saved.keep_awake,
            favicon: saved.favicon.clone(),
            webview: None,
            loading: false,
            last_active: SystemTime::now(),
        }
    }
}
