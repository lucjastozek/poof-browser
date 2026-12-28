//! Creates the poof profiles, spaces, pinned tabs, folders, favorites and logins read from Arc.
//! Nothing existing is replaced; the summary shown to the user is built here as well.

use super::*;
use crate::{
    import::{self, ArcImport, ImportedTab, PinnedEntry},
    passwords::{origin_of, NewLogin},
};

/// Tabs (pinned and favorites together) one import may add; a corrupt file cannot flood the UI.
const MAX_IMPORTED_TABS: usize = 2000;
const DEFAULT_COLOR: &str = "#6dc5e2";

#[derive(Default)]
struct Stats {
    profiles: usize,
    spaces: usize,
    spaces_kept: usize,
    tabs: usize,
    favorites: usize,
    passwords: usize,
    passwords_kept: usize,
    passwords_unusable: usize,
}

impl Browser {
    /// Creates the profiles, spaces, tabs and logins read from Arc. Nothing that already exists
    /// is replaced; returns the summary shown to the user.
    pub(super) fn apply_arc_import(&mut self, data: ArcImport) -> String {
        let mut stats = Stats::default();
        let mut notes = data.notes.clone();
        let mut profile_ids: HashMap<String, String> = HashMap::new();

        for space in &data.spaces {
            let profile_id =
                self.imported_profile(&data, &space.profile_dir, &mut profile_ids, &mut stats);
            self.import_space(space, &profile_id, &mut stats);
        }
        for profile in &data.profiles {
            if profile.favorites.is_empty() && profile.logins.is_empty() {
                continue;
            }
            let profile_id =
                self.imported_profile(&data, &profile.dir, &mut profile_ids, &mut stats);
            for favorite in &profile.favorites {
                if self.import_tab(&profile_id, None, None, Kind::Favorite, favorite, &stats) {
                    stats.favorites += 1;
                }
            }
            self.import_logins(&profile_id, &profile.logins, &mut stats, &mut notes);
        }

        self.save();
        self.push_state();
        summary(&stats, &notes)
    }

    /// Saves the logins with a usable https origin; the others are counted as skipped.
    fn import_logins(
        &mut self,
        profile_id: &str,
        logins: &[import::Login],
        stats: &mut Stats,
        notes: &mut Vec<String>,
    ) {
        let mut usable = Vec::new();
        for login in logins {
            match origin_of(&login.url) {
                Some(origin) => usable.push(NewLogin {
                    profile_id: profile_id.to_string(),
                    origin,
                    username: login.username.clone(),
                    password: login.password.clone(),
                }),
                None => stats.passwords_unusable += 1,
            }
        }
        match self.passwords.import_logins(usable) {
            Ok(counts) => {
                stats.passwords += counts.added;
                stats.passwords_kept += counts.already_saved;
                stats.passwords_unusable += counts.rejected;
            }
            Err(error) => notes.push(format!("Passwords could not be saved: {error:#}")),
        }
    }

    /// The poof profile for an Arc profile directory: one with the same name if it exists,
    /// otherwise a new one.
    fn imported_profile(
        &mut self,
        data: &ArcImport,
        dir: &str,
        ids: &mut HashMap<String, String>,
        stats: &mut Stats,
    ) -> String {
        if let Some(id) = ids.get(dir) {
            return id.clone();
        }
        let name = data
            .profiles
            .iter()
            .find(|p| p.dir == dir)
            .map(|p| clip(p.name.trim(), 40))
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "Arc".into());
        let existing = self
            .p
            .profiles
            .iter()
            .find(|p| p.name.to_lowercase() == name.to_lowercase())
            .map(|p| p.id.clone());
        let id = existing.unwrap_or_else(|| {
            let profile = Profile::new(name);
            let id = profile.id.clone();
            self.p.profiles.push(profile);
            stats.profiles += 1;
            id
        });
        ids.insert(dir.to_string(), id.clone());
        id
    }

    /// Adds one Arc space (with its pinned tabs, favorites and folders) to the profile it was
    /// mapped to.
    fn import_space(&mut self, space: &import::ArcSpace, profile_id: &str, stats: &mut Stats) {
        let name = clip(space.name.trim(), 40);
        let name = if name.is_empty() {
            "Space".into()
        } else {
            name
        };
        if self
            .p
            .spaces
            .iter()
            .any(|s| s.profile_id == profile_id && s.name == name)
        {
            stats.spaces_kept += 1;
            return;
        }
        let space_id = new_id();
        self.p.spaces.push(Space {
            id: space_id.clone(),
            profile_id: profile_id.to_string(),
            name,
            icon: clean_icon(&space.icon),
            color: if ok_color(&space.color) {
                space.color.clone()
            } else {
                DEFAULT_COLOR.into()
            },
        });
        stats.spaces += 1;

        // `order` is the position in the pinned section, counting loose tabs and folders alike.
        let mut order = 0;
        for entry in &space.pinned {
            match entry {
                PinnedEntry::Tab(tab) => {
                    if self.import_tab(profile_id, Some(&space_id), None, Kind::Pinned, tab, stats)
                    {
                        stats.tabs += 1;
                        order += 1;
                    }
                }
                PinnedEntry::Folder { name, tabs } => {
                    if self.import_folder(profile_id, &space_id, name, tabs, order, stats) {
                        order += 1;
                    }
                }
            }
        }
    }

    /// Adds a pinned folder and its tabs. The folder is dropped again when none of its tabs is
    /// imported; returns whether it was kept.
    fn import_folder(
        &mut self,
        profile_id: &str,
        space_id: &str,
        name: &str,
        tabs: &[ImportedTab],
        order: usize,
        stats: &mut Stats,
    ) -> bool {
        let folder_id = new_id();
        let folder_name = clip(name.trim(), 40);
        self.p.folders.push(TabFolder {
            id: folder_id.clone(),
            space_id: space_id.to_string(),
            name: if folder_name.is_empty() {
                "Folder".into()
            } else {
                folder_name
            },
            collapsed: false,
            pinned: true,
            order,
            live: None,
        });
        let mut added = 0;
        for tab in tabs {
            if self.import_tab(
                profile_id,
                Some(space_id),
                Some(&folder_id),
                Kind::Pinned,
                tab,
                stats,
            ) {
                stats.tabs += 1;
                added += 1;
            }
        }
        if added == 0 {
            self.p.folders.retain(|f| f.id != folder_id);
        }
        added > 0
    }

    /// Adds one saved tab (it loads when first shown). False when it is skipped.
    fn import_tab(
        &mut self,
        profile_id: &str,
        space_id: Option<&str>,
        folder_id: Option<&str>,
        kind: Kind,
        tab: &ImportedTab,
        stats: &Stats,
    ) -> bool {
        if stats.tabs + stats.favorites >= MAX_IMPORTED_TABS || !ok_url(&tab.url, 4096, false) {
            return false;
        }
        if kind == Kind::Favorite
            && self
                .tabs
                .iter()
                .any(|t| t.kind == Kind::Favorite && t.profile_id == profile_id && t.url == tab.url)
        {
            return false;
        }
        let saved = Saved {
            id: new_id(),
            profile_id: profile_id.to_string(),
            space_id: space_id.map(str::to_string),
            kind,
            url: tab.url.clone(),
            title: clip(tab.title.trim(), 300),
            favicon: None,
            folder_id: folder_id.map(str::to_string),
            custom_title: None,
            keep_awake: false,
        };
        self.tabs.push(Tab::from_saved(&saved));
        true
    }
}

/// One plain sentence for the toast: what was imported, plus any notes about what was skipped.
fn summary(stats: &Stats, notes: &[String]) -> String {
    let plural =
        |n: usize, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
    let mut parts = Vec::new();
    for (n, one, many) in [
        (stats.profiles, "profile", "profiles"),
        (stats.spaces, "space", "spaces"),
        (stats.tabs, "pinned tab", "pinned tabs"),
        (stats.favorites, "favorite", "favorites"),
        (stats.passwords, "password", "passwords"),
    ] {
        if n > 0 {
            parts.push(plural(n, one, many));
        }
    }
    let mut text = if parts.is_empty() {
        "Nothing new to import.".to_string()
    } else {
        format!("Imported {}.", parts.join(", "))
    };
    let mut kept = Vec::new();
    if stats.spaces_kept > 0 {
        kept.push(plural(stats.spaces_kept, "space", "spaces"));
    }
    if stats.passwords_kept > 0 {
        kept.push(plural(stats.passwords_kept, "password", "passwords"));
    }
    if !kept.is_empty() {
        text.push_str(&format!(" Already here: {}.", kept.join(", ")));
    }
    if stats.passwords_unusable > 0 {
        text.push_str(&format!(
            " {} skipped (not https or no room).",
            plural(stats.passwords_unusable, "password", "passwords")
        ));
    }
    for note in notes {
        text.push(' ');
        text.push_str(note);
    }
    text
}
