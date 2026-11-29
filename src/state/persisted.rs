//! Everything that lives in state.json: preferences plus the user's spaces, folders and tabs.

use super::{
    boosts::{Boost, BOOSTS_MAX},
    dev::{clean_host, OverridePreset, SiteOverride, OVERRIDE_PRESETS_MAX, SITE_OVERRIDES_MAX},
    display::{clamp_ui_scale, default_ui_scale, storable_zoom, ReadingPrefs, SITE_ZOOM_SITES_MAX},
    link_rules::{target_exists, LinkRule, RuleTarget, LINK_RULES_MAX},
    model::*,
    storage::write_json_atomically,
};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs, path::Path};

fn yes() -> bool {
    true
}

fn default_search_engine() -> String {
    "duckduckgo".into()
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

/// Most schedule rules a user can keep.
pub const SCHEDULES_MAX: usize = 20;

/// "At [start] to [end], open [space]". Times are local "HH:MM"; a range may cross midnight.
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct SpaceSchedule {
    pub start: String,
    pub end: String,
    pub space: String,
}

fn minutes_of(hhmm: &str) -> Option<u16> {
    let (h, m) = hhmm.split_once(':')?;
    let (h, m) = (h.parse::<u16>().ok()?, m.parse::<u16>().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

impl SpaceSchedule {
    /// Both times are real "HH:MM" values.
    pub fn is_valid(&self) -> bool {
        minutes_of(&self.start).is_some() && minutes_of(&self.end).is_some()
    }

    /// True when `minute` (minutes since local midnight) falls inside the range.
    pub fn covers(&self, minute: u16) -> bool {
        match (minutes_of(&self.start), minutes_of(&self.end)) {
            (Some(s), Some(e)) if s < e => (s..e).contains(&minute),
            (Some(s), Some(e)) if s > e => minute >= s || minute < e,
            _ => false,
        }
    }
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
    pub files: Vec<crate::state::SidebarFile>,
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
        }
    }
}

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
        self.devtools_size = self.devtools_size.clamp(240.0, 800.0);
    }

    /// Drops rules that point at a space or profile that no longer exists, and caps the list.
    pub fn prune_link_rules(&mut self) {
        let (spaces, profiles) = (&self.spaces, &self.profiles);
        self.link_rules
            .retain(|rule| target_exists(&rule.target, spaces, profiles));
        self.link_rules.truncate(LINK_RULES_MAX);
        if self
            .link_fallback
            .as_ref()
            .is_some_and(|target| !target_exists(target, spaces, profiles))
        {
            self.link_fallback = None;
        }
    }

    /// Keeps the 400 most-visited sites (single sort instead of repeated scans).
    pub fn prune_sites(&mut self) {
        const MAX: usize = 400;
        if self.sites.len() <= MAX {
            return;
        }
        let mut ranked: Vec<(String, u32)> = self
            .sites
            .iter()
            .map(|(k, s)| (k.clone(), s.count))
            .collect();
        ranked.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
        let excess = self.sites.len() - MAX;
        for (key, _) in ranked.into_iter().take(excess) {
            self.sites.remove(&key);
        }
    }

    fn read(path: &Path) -> Option<Self> {
        // Parse straight from the file; no second in-memory copy of the whole document.
        let file = fs::File::open(path).ok()?;
        serde_json::from_reader(std::io::BufReader::new(file)).ok()
    }

    pub fn load(path: &Path) -> Self {
        // Fall back to the last good backup if the main file is missing or corrupt.
        let mut p: Self = Self::read(path)
            .or_else(|| Self::read(&path.with_extension("json.bak")))
            .unwrap_or_default();
        if p.spaces.is_empty() || p.profiles.is_empty() {
            p = Self::default();
        }
        // The previous folder implementation forced every folder and its tabs into Pinned.
        // Convert those legacy folders to ordinary tabs once, preserving membership.
        if p.folder_layout_version < 1 {
            for folder in p.folders.iter_mut() {
                folder.pinned = false;
            }
            for saved in p.saved.iter_mut().filter(|s| s.folder_id.is_some()) {
                saved.kind = Kind::Normal;
            }
            p.folder_layout_version = 1;
        }
        // Older versions stored an emoji as the space icon; swap those for a real icon.
        for s in p.spaces.iter_mut() {
            if !valid_icon(&s.icon) {
                s.icon = "house".into();
            }
        }
        if !p.sidebar_width.is_finite() {
            p.sidebar_width = default_sidebar_width();
        }
        p.sidebar_width = p.sidebar_width.clamp(180.0, 480.0);
        p.sanitize_devtools_preferences();
        p.prune_link_rules();
        p.boosts = std::mem::take(&mut p.boosts)
            .into_iter()
            .filter_map(Boost::cleaned)
            .take(BOOSTS_MAX)
            .collect();
        p.tab_sleep_minutes = p.tab_sleep_minutes.min(10_080);
        p.ui_scale = clamp_ui_scale(p.ui_scale);
        p.site_zoom
            .retain(|host, z| !host.is_empty() && storable_zoom(*z).is_some());
        while p.site_zoom.len() > SITE_ZOOM_SITES_MAX {
            let Some(old) = p.site_zoom.keys().next().cloned() else {
                break;
            };
            p.site_zoom.remove(&old);
        }
        p.reading = p.reading.sanitized();
        p.site_overrides = std::mem::take(&mut p.site_overrides)
            .into_iter()
            .filter_map(|(host, o)| Some((clean_host(&host)?, o.cleaned()?)))
            .take(SITE_OVERRIDES_MAX)
            .collect();
        p.override_presets = std::mem::take(&mut p.override_presets)
            .into_iter()
            .filter_map(OverridePreset::cleaned)
            .take(OVERRIDE_PRESETS_MAX)
            .collect();
        p.project_folder = p.project_folder.trim().chars().take(500).collect();
        if !matches!(p.editor.as_str(), "vscode" | "cursor") {
            p.editor = default_editor();
        }
        let spaces: Vec<String> = p.spaces.iter().map(|s| s.id.clone()).collect();
        p.schedules.retain(|r| {
            spaces.contains(&r.space)
                && minutes_of(&r.start).is_some()
                && minutes_of(&r.end).is_some()
        });
        p.schedules.truncate(SCHEDULES_MAX);
        p.resume.retain(|id, _| spaces.contains(id));
        if !matches!(p.theme.as_str(), "system" | "light" | "dark") {
            p.theme = system();
        }
        if !p.spaces.iter().any(|s| s.id == p.current_space) {
            p.current_space = p.spaces[0].id.clone();
        }
        p
    }

    /// Writes compact JSON atomically and keeps the previous file as `.bak`.
    /// Returns whether the save succeeded.
    pub fn save(&self, path: &Path) -> bool {
        write_json_atomically(self, path, true)
    }
}
