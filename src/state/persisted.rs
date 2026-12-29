//! Everything that lives in state.json: preferences plus the user's spaces, folders and tabs.

mod load;

use super::{
    boosts::Boost,
    dev::{OverridePreset, SiteOverride},
    display::{default_ui_scale, ReadingPrefs},
    link_rules::{LinkRule, RuleTarget},
    model::*,
    schedule::SpaceSchedule,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

fn yes() -> bool {
    true
}

/// Kept in step with `DEFAULT_ENGINE` in browser/search.rs.
fn default_search_engine() -> String {
    "ecosia".into()
}

fn system() -> String {
    "system".into()
}

fn default_editor() -> String {
    "vscode".into()
}

fn default_sidebar_width() -> f64 {
    280.0
}
fn default_devtools_position() -> String {
    "right".into()
}
fn default_devtools_size() -> f64 {
    420.0
}
/// Background tabs release their WebView (and its renderer process) after this many idle minutes.
fn default_tab_sleep_minutes() -> u64 {
    10
}

#[derive(Serialize, Deserialize)]
pub struct Persisted {
    /// Space schedule: opening the browser inside a range opens that space.
    #[serde(default)]
    pub schedules: Vec<SpaceSchedule>,
    /// Tabs each space was last used with (space id -> tab ids, oldest first), for the
    /// "Continue" cards shown on launch.
    #[serde(default)]
    pub resume: HashMap<String, Vec<String>>,
    /// Tabs where the user started a video (tab ids). Kept across restarts, so the first page of each after the
    /// browser is reopened still counts its video as the user's (see `pip/track.js`).
    #[serde(default)]
    pub video_tabs: Vec<String>,
    pub profiles: Vec<Profile>,
    pub spaces: Vec<Space>,
    pub saved: Vec<Saved>,
    #[serde(default)]
    pub folders: Vec<TabFolder>,
    /// One-time migration away from the previous always-pinned folder behavior.
    #[serde(default)]
    pub folder_layout_version: u8,
    pub current_space: String,
    #[serde(default = "yes")]
    pub auto_pip: bool,
    /// Id of the search engine for text typed in the address bar (`browser/search.rs`).
    #[serde(default = "default_search_engine")]
    pub search_engine: String,
    /// Keyboard shortcut overrides: action id to chord, `""` when the user removed it.
    #[serde(default)]
    pub shortcuts: HashMap<String, String>,
    /// Offer to save logins and fill saved ones.
    #[serde(default = "yes")]
    pub save_passwords: bool,
    /// Reopen the tabs that were open when the browser was closed.
    #[serde(default)]
    pub restore_tabs: bool,
    /// Last active tab per space (space id -> tab id); only kept while `restore_tabs` is on.
    #[serde(default)]
    pub active_tabs: HashMap<String, String>,
    /// "system" | "light" | "dark"
    #[serde(default = "system")]
    pub theme: String,
    /// Width of the expanded sidebar in logical pixels.
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: f64,
    /// Whether the sidebar is fully hidden.
    #[serde(default)]
    pub sidebar_collapsed: bool,
    /// Show the sidebar as a compact icon rail when it is not collapsed.
    #[serde(default)]
    pub sidebar_compact: bool,
    /// Dock side for the embedded WebView2 DevTools frontend.
    #[serde(default = "default_devtools_position")]
    pub devtools_position: String,
    /// Logical pixels allocated to the DevTools pane.
    #[serde(default = "default_devtools_size")]
    pub devtools_size: f64,
    #[serde(default)]
    pub sites: HashMap<String, Site>,
    /// Store extensions we already tried to preinstall (so removing one sticks).
    #[serde(default)]
    pub preinstalled: Vec<String>,
    /// Minutes of inactivity before a background tab is unloaded from memory (0 = never).
    /// Tabs playing audio are never unloaded. The tab stays in the sidebar and reloads on click.
    #[serde(default = "default_tab_sleep_minutes")]
    pub tab_sleep_minutes: u64,
    /// Air Traffic Control: where links from other apps open. First matching rule wins.
    #[serde(default)]
    pub link_rules: Vec<LinkRule>,
    /// Little Arc: links from other apps open in a small chrome-less window. Off by default.
    #[serde(default)]
    pub mini_window: bool,
    /// Peek: Alt+click on a link previews it in an overlay. Off by default.
    #[serde(default)]
    pub peek_links: bool,
    /// A very quiet tick when a tab is dropped onto Pinned. Off by default.
    #[serde(default)]
    pub feedback_sound: bool,
    /// Boosts: per-site CSS, JS and zapped elements.
    #[serde(default)]
    pub boosts: Vec<Boost>,
    /// Where links that match no rule open; `None` keeps the space that is showing.
    #[serde(default)]
    pub link_fallback: Option<RuleTarget>,
    /// Set once any favorite has existed; the empty-favorites hint never comes back after that.
    #[serde(default)]
    pub used_favorites: bool,
    /// Same for pinned tabs, in any space.
    #[serde(default)]
    pub used_pinned: bool,
    /// Files and folders pinned in the sidebar (see `SidebarFile`).
    #[serde(default)]
    pub files: Vec<SidebarFile>,
    /// Tabs opened over the browser's whole life (not how many are open now). The empty-list
    /// tips show from the 3rd to the 49th, so they neither greet a brand-new user nor linger.
    #[serde(default)]
    pub tabs_opened: u32,
    /// Device-mode page size [width, height] per site (host without `www.`), in CSS pixels.
    #[serde(default)]
    pub device_sizes: HashMap<String, [u32; 2]>,
    /// Device-mode size used last; the start size for sites without their own.
    #[serde(default)]
    pub device_last: Option<[u32; 2]>,
    /// Interface scale in percent (90 to 130); scales the sidebar and the layout around the page.
    #[serde(default = "default_ui_scale")]
    pub ui_scale: u32,
    /// Stronger text, borders and focus rings in the browser's own UI.
    #[serde(default)]
    pub high_contrast: bool,
    /// Page zoom per site (host without `www.`); 100% is never stored.
    #[serde(default)]
    pub site_zoom: HashMap<String, f64>,
    /// Font and spacing of the text-only reading view.
    #[serde(default)]
    pub reading: ReadingPrefs,
    /// Throttling, user agent, cookies and storage per site (host without `www.`).
    #[serde(default)]
    pub site_overrides: HashMap<String, SiteOverride>,
    /// Saved throttle + user agent combinations offered in Settings > Developer.
    #[serde(default)]
    pub override_presets: Vec<OverridePreset>,
    /// The project's source folder: where "open in editor" looks for files and what the Dev
    /// space watches.
    #[serde(default)]
    pub project_folder: String,
    /// Opt-in: reload the Dev space's local tabs when files in `project_folder` change.
    #[serde(default)]
    pub dev_reload: bool,
    /// "vscode" | "cursor"
    #[serde(default = "default_editor")]
    pub editor: String,
    /// The space created for local dev servers.
    #[serde(default)]
    pub dev_space: Option<String>,
    /// "No thanks" was chosen on the dev-server offer; Settings can still create the space.
    #[serde(default)]
    pub dev_offer_dismissed: bool,
    /// The welcome tour has ended (finished, skipped or closed). A new profile starts with it
    /// `false`; a state file written before the tour existed reads as `true`, so it never shows.
    #[serde(default = "yes")]
    pub welcome_done: bool,
    /// Extensions pinned to the toolbar, by folder name.
    #[serde(default)]
    pub pinned_exts: Vec<String>,
    /// Extensions turned off, by folder name. They are not loaded until the next start.
    #[serde(default)]
    pub disabled_exts: Vec<String>,
}

impl Default for Persisted {
    fn default() -> Self {
        let profile = Profile::new("Personal");
        let pid = profile.id.clone();
        let sid = new_id();
        Self {
            profiles: vec![profile],
            spaces: vec![Space {
                id: sid.clone(),
                profile_id: pid,
                name: "Home".into(),
                icon: "house".into(),
                color: "#6dc5e2".into(),
            }],
            schedules: vec![],
            resume: HashMap::new(),
            video_tabs: Vec::new(),
            saved: vec![],
            folders: vec![],
            folder_layout_version: 1,
            current_space: sid,
            auto_pip: true,
            search_engine: default_search_engine(),
            shortcuts: HashMap::new(),
            save_passwords: true,
            restore_tabs: false,
            active_tabs: HashMap::new(),
            theme: system(),
            sidebar_width: default_sidebar_width(),
            sidebar_collapsed: false,
            sidebar_compact: false,
            devtools_position: default_devtools_position(),
            devtools_size: default_devtools_size(),
            sites: HashMap::new(),
            preinstalled: vec![],
            tab_sleep_minutes: default_tab_sleep_minutes(),
            link_rules: vec![],
            boosts: vec![],
            mini_window: false,
            peek_links: false,
            feedback_sound: false,
            link_fallback: None,
            used_favorites: false,
            used_pinned: false,
            files: Vec::new(),
            tabs_opened: 0,
            device_sizes: HashMap::new(),
            device_last: None,
            ui_scale: default_ui_scale(),
            high_contrast: false,
            site_zoom: HashMap::new(),
            reading: ReadingPrefs::default(),
            site_overrides: HashMap::new(),
            override_presets: vec![],
            project_folder: String::new(),
            dev_reload: false,
            editor: default_editor(),
            dev_space: None,
            dev_offer_dismissed: false,
            welcome_done: false,
            pinned_exts: vec![],
            disabled_exts: vec![],
        }
    }
}

const DEVTOOLS_SIZE_MIN: f64 = 240.0;
const DEVTOOLS_SIZE_MAX: f64 = 800.0;

impl Persisted {
    pub(super) fn sanitize_devtools_preferences(&mut self) {
        if !matches!(
            self.devtools_position.as_str(),
            "right" | "left" | "bottom" | "top"
        ) {
            self.devtools_position = default_devtools_position();
        }
        if !self.devtools_size.is_finite() {
            self.devtools_size = default_devtools_size();
        }
        self.devtools_size = self
            .devtools_size
            .clamp(DEVTOOLS_SIZE_MIN, DEVTOOLS_SIZE_MAX);
    }
}
