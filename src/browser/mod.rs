//! The browser: window, sidebar, tabs and everything that connects them.
//!
//! `Browser` owns all state. Its behavior is split by topic into the sibling modules below, each
//! contributing an `impl Browser` block (tabs, spaces, split view, DevTools, ...). Free helpers
//! live in the small modules (`sanitize`, `geometry`, `platform`, ...); every module sees the
//! imports and helpers of this file through `use super::*`.

// Some helpers are only used by the Windows-specific code paths.
#![cfg_attr(not(windows), allow(dead_code, unused_imports, unused_variables))]

use crate::{
    default_browser,
    extensions::{self, store},
    passwords::PasswordStore,
    pip,
    state::{
        boosts_for, file_name, load_downloads, load_history, new_id, ok_selector, save_downloads,
        save_history, unique_path, valid_icon, Boost, DownloadEntry, DownloadStatus, HistoryEntry,
        Kind, LiveFolder, LiveItem, LiveSource, OverridePreset, Persisted, Profile, ReadingPrefs,
        RuleMatch, RuleTarget, Saved, SiteOverride, Space, SpaceSchedule, TabFolder, BOOSTS_MAX,
        BOOST_ZAP_MAX, LIVE_INTERVAL_MAX, LIVE_INTERVAL_MIN,
    },
    updater, UserEvent,
};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    cell::{Cell, RefCell},
    collections::{hash_map::DefaultHasher, HashMap, HashSet},
    fs,
    hash::{Hash, Hasher},
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tao::{
    event_loop::EventLoopProxy,
    window::{Theme, Window},
};
use wry::{
    dpi::{LogicalPosition, LogicalSize},
    NewWindowResponse, Rect, WebContext, WebView, WebViewBuilder,
};

#[cfg(windows)]
use wry::WebViewExtWindows;

mod arc_import;
mod arc_import_apply;
mod backup;
mod boosts;
mod capture;
mod capture_shot;
mod cdp;
mod clean_link;
mod commands;
mod constants;
mod context_menu;
mod default_app;
mod dev_space;
mod dev_watch;
mod device;
mod devtools;
mod display;
mod download_actions;
mod download_hooks;
mod downloads;
mod editor;
mod error_page;
mod events;
mod ext_popup;
mod extensions_ui;
mod external;
mod file_drop;
mod files;
mod folders;
mod fullscreen;
mod geometry;
mod history;
mod launch;
mod layout;
mod link_routing;
mod live_folders;
mod load_bar;
mod maintenance;
mod messages;
mod mini;
mod navigation_errors;
mod page_background;
mod page_load;
mod page_messages;
mod page_shortcuts;
mod passwords;
mod pdf_assets;
mod pdf_viewer;
mod peek;
mod persistence;
mod pip_app;
mod platform;
mod popup;
mod popup_watch;
mod profile_cleanup;
mod quiet_failures;
mod sanitize;
mod scripts;
pub mod search;
mod settings;
#[cfg(windows)]
mod shortcut_hook;
mod shortcuts;
mod sidebar_page;
mod sidebar_state;
mod site_overrides;
mod spaces;
mod split;
mod switcher;
mod tab_close;
mod tab_crash;
mod tab_options;
mod tabs;
mod tools_popover;
mod types;
mod undo;
mod undoable;
mod update;
mod view_backdrop;
mod webview;
mod webview_events;

use cdp::*;
use constants::*;
use dev_watch::DevWatcher;
use devtools::*;
use display::*;
use download_hooks::*;
use downloads::Lingering;
use geometry::*;
use messages::*;
use navigation_errors::*;
use persistence::*;
use platform::*;
use sanitize::*;
use scripts::*;
#[cfg(windows)]
use shortcut_hook::*;
use sidebar_page::*;
use types::*;
use webview_events::*;

pub use persistence::prepare_data_dir;

pub struct Browser {
    window: Window,
    proxy: EventLoopProxy<UserEvent>,
    root: PathBuf,
    sidebar: WebView,
    ui_ctx: WebContext,
    /// One WebContext (= one user-data folder = one browser profile) per profile.
    contexts: HashMap<String, WebContext>,
    ext_done: HashSet<String>,
    p: Persisted,
    tabs: Vec<Tab>,
    /// Last active tab per space.
    active: HashMap<String, String>,
    visible: Option<String>,
    overlay: bool,
    /// Box of the Downloads popover (window coordinates) while it is open; cut out of the page.
    downloads_hole: Option<[f64; 4]>,
    /// Ports of the dev servers offered as a Dev space, while the offer is showing.
    dev_offer: Option<Vec<u16>>,
    /// Running file watcher of the Dev space (opt-in).
    dev_watch: Option<DevWatcher>,
    /// Per tab: the site and override last applied to its WebView.
    override_applied: HashMap<String, String>,
    fullscreen: bool,
    closed_tabs: Vec<String>,
    /// Destructive sidebar actions that can still be undone (newest last).
    undo_stack: Vec<(String, undo::Undo)>,
    /// Collects tabs closed by the command that is running, for one undo entry.
    undo_rec: Option<undo::UndoRec>,
    /// Sidebar files that were missing at the last check (see `files.rs`).
    file_check: files::FileCheck,
    /// A backup file that was read and previewed, waiting for the person's choices.
    pending_backup: backup::PendingBackup,
    /// Files dropped on the sidebar, waiting for the sidebar to say where they landed.
    pending_drop: Vec<PathBuf>,
    devtools_open: bool,
    devtools: Option<WebView>,
    devtools_tab: Option<String>,
    /// The panel's connection to the inspected page's DevTools protocol.
    devtools_session: Option<DevToolsSession>,
    /// Protocol events waiting for the panel; shared with the page's event handlers.
    devtools_events: Arc<DevToolsQueue>,
    /// Design to code: previewed changes waiting to be written, and what can be undone.
    devtools_source: DevToolsSource,
    /// Device mode: the emulated page size in CSS pixels (`device.rs`); `None` = off.
    device: Option<[f64; 2]>,
    device_chrome_shown: Cell<bool>,
    chrome_shown: Cell<bool>,
    /// Hash of the last state pushed to the sidebar; identical states are not re-sent.
    last_state_hash: Cell<u64>,
    /// Cached list of visited sites (the palette and autofill), rebuilt only when visit stats change.
    sugg_cache: RefCell<Option<Vec<Value>>>,
    save_dirty: bool,
    last_save: Instant,
    /// Recent crashes per tab (window start, count), to avoid reload loops.
    crashes: HashMap<String, (Instant, u32)>,
    history: Vec<HistoryEntry>,
    history_dirty: bool,
    last_history_save: Instant,
    /// Filter currently typed into the history view.
    history_query: String,
    /// Last URL written to history per tab, so the same page is not logged twice.
    logged_urls: HashMap<String, String>,
    /// Tabs opened in the background that have not been visited yet (keeps ctrl+click order).
    bg_tabs: HashSet<String>,
    /// Whether the sidebar WebView is currently painted as a black backdrop (fullscreen).
    fs_css: Cell<bool>,
    /// The window was maximized when fullscreen started, so it can be maximized again afterwards.
    was_maximized: bool,
    /// Tab ids, most recently used first.
    mru: Vec<String>,
    switcher: Option<Switcher>,
    split: Option<Split>,
    peek: bool,
    scrollbar_visible: bool,
    split_chrome_shown: Cell<bool>,
    tab_drag: bool,
    saved_splits: Vec<Split>,
    /// Tabs where the user started a video (only those are worth waking for auto-PIP).
    vid_tabs: HashSet<String>,
    /// Tabs where the user started a video, kept in state.json across restarts (`Persisted::video_tabs`).
    watched_tabs: HashSet<String>,
    /// The tabs whose first page after the browser was opened has not been loaded yet: that page's video
    /// counts as the user's (see `pip/track.js`). Emptied as the tabs load.
    watched_seed: HashSet<String>,
    /// Problems counted per tab by `js/problems.js` (red dot on the tab row).
    tab_errors: HashMap<String, u32>,
    /// The link-preview overlay, when one is open.
    link_peek: Option<peek::Peek>,
    /// The popup of a pinned extension, when one is open.
    ext_popup: Option<ext_popup::ExtPopup>,
    /// Bumped on every open and close of the extension popup, so a pending retry can tell it is stale.
    ext_popup_epoch: u64,
    /// The page tools menu, while it is open as a native popover.
    tools_popover: Option<tools_popover::ToolsPopover>,
    /// Media a page reported, by tab: (playing, title, artist). Shown as the mini player.
    media: HashMap<String, (bool, String, String)>,
    /// Open popup windows (sign-in, `window.open`), by window id.
    popups: HashMap<tao::window::WindowId, popup::Popup>,
    /// Tabs currently showing a Picture-in-Picture window: never slept or memory-trimmed.
    pip_tabs: HashSet<String>,
    /// The tab whose video went to picture-in-picture because the browser window went to another app.
    pip_for_app: Option<String>,
    /// The loading line over the top of the page, made the first time a page loads.
    load_bar: Option<load_bar::LoadBar>,
    /// Tabs whose page reported live capture or a call: never slept, never memory-trimmed.
    live_tabs: HashSet<String>,
    /// Tabs holding unsent form input or a long scroll position: never auto-slept.
    sleep_hold: HashSet<String>,
    /// Scroll / form state of tabs, restored when they wake.
    sleep_snaps: HashMap<String, SleepSnap>,
    /// Hidden tabs whose WebView2 memory target is currently LOW.
    low_mem: HashSet<String>,
    /// When the sidebar last received a state snapshot, and whether a newer one is waiting.
    last_push: Cell<Instant>,
    /// True only while a swipe switch pushes the new space's tabs before its WebView exists;
    /// tells the sidebar not to show the empty stage for the momentarily empty page area.
    switching_space: Cell<bool>,
    state_dirty: Cell<bool>,
    /// A downloaded, verified installer to run when the browser closes.
    pending_update: Option<PathBuf>,
    /// The page picture is being captured; the page is hidden once the sidebar shows it.
    awaiting_backdrop: bool,
    /// A newer release the user has not answered yet.
    offered_update: Option<updater::Update>,
    /// The user chose "Update now": install and restart as soon as the download is ready.
    update_now: bool,
    /// What the settings view shows about update checks.
    update_status: update::UpdateStatus,
    /// Saved logins (encrypted on disk, see `crate::passwords`).
    passwords: PasswordStore,
    /// A login the user hasn't answered the save prompt for yet.
    password_offer: Option<passwords::PasswordOffer>,
    /// An import from another browser is reading files on a background thread.
    importing: bool,
    /// Live folders being refreshed right now, with the source each fetch was started for.
    live_fetching: HashMap<String, LiveSource>,
    /// Newest first; running ones are backed by a WebView2 operation (`download_hooks`).
    downloads: Vec<DownloadEntry>,
    /// WebViews of closed tabs kept alive while their downloads run.
    lingering: Vec<Lingering>,
    /// The sidebar has loaded and asked for its first state.
    sidebar_ready: bool,
    /// The sidebar has reported ready once during this run (schedule and cards apply once).
    launched: bool,
    /// Links handed over before the sidebar was ready; opened as soon as it is.
    startup_urls: Vec<String>,
}

/// An instant far enough in the past that a rate-limited action is due immediately.
fn long_ago(interval: Duration) -> Instant {
    Instant::now()
        .checked_sub(interval)
        .unwrap_or_else(Instant::now)
}

/// The sidebar WebView and the context it lives in, with the saved interface scale applied.
fn open_sidebar(
    window: &Window,
    proxy: &EventLoopProxy<UserEvent>,
    root: &Path,
    ui_scale: u32,
) -> Result<(WebContext, WebView)> {
    let mut ui_ctx = WebContext::new(Some(root.join("ui")));
    let sidebar = create_sidebar(window, proxy, &mut ui_ctx)?;
    if let Err(error) = sidebar.zoom(f64::from(ui_scale) / 100.0) {
        log::warn!("setting the interface scale failed: {error}");
    }
    Ok((ui_ctx, sidebar))
}

impl Browser {
    pub fn new(window: Window, proxy: EventLoopProxy<UserEvent>, root: PathBuf) -> Result<Self> {
        updater::spawn_check(proxy.clone(), root.clone());
        capture::spawn_screenshot_watch(proxy.clone());
        let data_dir = root.clone();
        let p = load_state(&root);
        let (ui_ctx, sidebar) = open_sidebar(&window, &proxy, &root, p.ui_scale)?;

        let tabs = p.saved.iter().map(Tab::from_saved).collect();
        let watched_tabs: HashSet<String> = p.video_tabs.iter().cloned().collect();
        let watched_seed = watched_tabs.clone();

        let history = load_history(&root.join("history.json"));
        let downloads = load_downloads(&root.join("downloads.json"));
        let initial_active = if p.restore_tabs {
            p.active_tabs.clone()
        } else {
            HashMap::new()
        };

        let mut b = Self {
            window,
            proxy,
            root,
            sidebar,
            ui_ctx,
            contexts: HashMap::new(),
            ext_done: HashSet::new(),
            p,
            tabs,
            active: initial_active,
            visible: None,
            overlay: false,
            downloads_hole: None,
            dev_offer: None,
            dev_watch: None,
            override_applied: HashMap::new(),
            fullscreen: false,
            closed_tabs: Vec::new(),
            undo_stack: Vec::new(),
            undo_rec: None,
            file_check: Default::default(),
            pending_backup: None,
            pending_drop: Vec::new(),
            devtools_open: false,
            devtools: None,
            devtools_tab: None,
            devtools_session: None,
            devtools_events: Arc::default(),
            devtools_source: DevToolsSource::default(),
            device: None,
            device_chrome_shown: Cell::new(false),
            chrome_shown: Cell::new(false),
            last_state_hash: Cell::new(0),
            sugg_cache: RefCell::new(None),
            save_dirty: false,
            last_save: long_ago(SAVE_MIN_INTERVAL),
            crashes: HashMap::new(),
            history,
            history_dirty: false,
            last_history_save: Instant::now(),
            history_query: String::new(),
            logged_urls: HashMap::new(),
            bg_tabs: HashSet::new(),
            fs_css: Cell::new(false),
            was_maximized: false,
            mru: Vec::new(),
            switcher: None,
            split: None,
            peek: false,
            scrollbar_visible: true,
            split_chrome_shown: Cell::new(false),
            tab_drag: false,
            saved_splits: Vec::new(),
            vid_tabs: HashSet::new(),
            watched_tabs,
            watched_seed,
            tab_errors: HashMap::new(),
            link_peek: None,
            ext_popup: None,
            ext_popup_epoch: 0,
            tools_popover: None,
            media: HashMap::new(),
            popups: HashMap::new(),
            pip_tabs: HashSet::new(),
            pip_for_app: None,
            load_bar: None,
            live_tabs: HashSet::new(),
            sleep_hold: HashSet::new(),
            sleep_snaps: HashMap::new(),
            low_mem: HashSet::new(),
            last_push: Cell::new(long_ago(STATE_MIN_INTERVAL)),
            switching_space: Cell::new(false),
            state_dirty: Cell::new(false),
            pending_update: None,
            awaiting_backdrop: false,
            offered_update: None,
            update_now: false,
            update_status: update::UpdateStatus::initial(),
            passwords: PasswordStore::open(&data_dir),
            password_offer: None,
            importing: false,
            live_fetching: HashMap::new(),
            downloads,
            lingering: Vec::new(),
            sidebar_ready: false,
            launched: false,
            startup_urls: Vec::new(),
        };
        b.apply_theme();
        b.preinstall();
        b.prune_history();
        shortcuts::apply_keymap(&b.p.shortcuts);
        Ok(b)
    }
}
