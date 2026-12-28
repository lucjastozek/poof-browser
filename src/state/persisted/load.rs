//! Reading state.json tolerantly: old values are migrated and invalid ones replaced on load.

use super::{default_editor, default_sidebar_width, system, Persisted};
use crate::state::{
    boosts::{Boost, BOOSTS_MAX},
    dev::{clean_host, OverridePreset, OVERRIDE_PRESETS_MAX, SITE_OVERRIDES_MAX},
    display::{clamp_ui_scale, storable_zoom, SITE_ZOOM_SITES_MAX},
    link_rules::{target_exists, LINK_RULES_MAX},
    model::{valid_icon, Kind},
    schedule::SCHEDULES_MAX,
    storage::{read_json, write_json_atomically},
};
use std::path::Path;

const SIDEBAR_WIDTH_MIN: f64 = 180.0;
const SIDEBAR_WIDTH_MAX: f64 = 480.0;
/// One week, the longest background tabs may be allowed to stay awake.
const TAB_SLEEP_MINUTES_MAX: u64 = 10_080;
const PROJECT_FOLDER_MAX: usize = 500;
const SITES_MAX: usize = 400;

impl Persisted {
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

    /// Keeps the most-visited sites, with one sort instead of repeated scans.
    pub fn prune_sites(&mut self) {
        if self.sites.len() <= SITES_MAX {
            return;
        }
        let mut ranked: Vec<(String, u32)> = self
            .sites
            .iter()
            .map(|(k, s)| (k.clone(), s.count))
            .collect();
        ranked.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
        let excess = self.sites.len() - SITES_MAX;
        for (key, _) in ranked.into_iter().take(excess) {
            self.sites.remove(&key);
        }
    }

    pub fn load(path: &Path) -> Self {
        // Fall back to the last good backup if the main file is missing or corrupt.
        let mut p: Self = read_json(path)
            .or_else(|| read_json(&path.with_extension("json.bak")))
            .unwrap_or_default();
        if p.spaces.is_empty() || p.profiles.is_empty() {
            p = Self::default();
        }
        p.migrate_legacy_folders();
        p.sanitize_preferences();
        p.prune_link_rules();
        p.sanitize_site_data();
        p.sanitize_spaces();
        p
    }

    /// Writes compact JSON atomically and keeps the previous file as `.bak`.
    /// Returns whether the save succeeded.
    pub fn save(&self, path: &Path) -> bool {
        write_json_atomically(self, path, true)
    }

    /// The previous folder implementation forced every folder and its tabs into Pinned; they
    /// become ordinary tabs once, keeping their membership.
    fn migrate_legacy_folders(&mut self) {
        if self.folder_layout_version >= 1 {
            return;
        }
        for folder in self.folders.iter_mut() {
            folder.pinned = false;
        }
        for saved in self.saved.iter_mut().filter(|s| s.folder_id.is_some()) {
            saved.kind = Kind::Normal;
        }
        self.folder_layout_version = 1;
    }

    fn sanitize_preferences(&mut self) {
        if !self.sidebar_width.is_finite() {
            self.sidebar_width = default_sidebar_width();
        }
        self.sidebar_width = self
            .sidebar_width
            .clamp(SIDEBAR_WIDTH_MIN, SIDEBAR_WIDTH_MAX);
        self.sanitize_devtools_preferences();
        self.tab_sleep_minutes = self.tab_sleep_minutes.min(TAB_SLEEP_MINUTES_MAX);
        self.ui_scale = clamp_ui_scale(self.ui_scale);
        self.reading = std::mem::take(&mut self.reading).sanitized();
        self.project_folder = self
            .project_folder
            .trim()
            .chars()
            .take(PROJECT_FOLDER_MAX)
            .collect();
        if !matches!(self.editor.as_str(), "vscode" | "cursor") {
            self.editor = default_editor();
        }
        if !matches!(self.theme.as_str(), "system" | "light" | "dark") {
            self.theme = system();
        }
    }

    fn sanitize_site_data(&mut self) {
        self.boosts = std::mem::take(&mut self.boosts)
            .into_iter()
            .filter_map(Boost::cleaned)
            .take(BOOSTS_MAX)
            .collect();
        self.site_zoom
            .retain(|host, z| !host.is_empty() && storable_zoom(*z).is_some());
        while self.site_zoom.len() > SITE_ZOOM_SITES_MAX {
            let Some(old) = self.site_zoom.keys().next().cloned() else {
                break;
            };
            self.site_zoom.remove(&old);
        }
        self.site_overrides = std::mem::take(&mut self.site_overrides)
            .into_iter()
            .filter_map(|(host, o)| Some((clean_host(&host)?, o.cleaned()?)))
            .take(SITE_OVERRIDES_MAX)
            .collect();
        self.override_presets = std::mem::take(&mut self.override_presets)
            .into_iter()
            .filter_map(OverridePreset::cleaned)
            .take(OVERRIDE_PRESETS_MAX)
            .collect();
    }

    /// Replaces invalid space icons (older builds stored emoji) and drops schedules and resume
    /// data for spaces that no longer exist.
    fn sanitize_spaces(&mut self) {
        for s in self.spaces.iter_mut() {
            if !valid_icon(&s.icon) {
                s.icon = "house".into();
            }
        }
        let spaces: Vec<String> = self.spaces.iter().map(|s| s.id.clone()).collect();
        self.schedules
            .retain(|r| spaces.contains(&r.space) && r.is_valid());
        self.schedules.truncate(SCHEDULES_MAX);
        self.resume.retain(|id, _| spaces.contains(id));
        if !self.spaces.iter().any(|s| s.id == self.current_space) {
            self.current_space = self.spaces[0].id.clone();
        }
    }
}
