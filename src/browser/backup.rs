//! Backup: spaces (with pinned tabs and folders), favorites, boosts, link rules, shortcuts and
//! space schedules go into one `.poof` file, and come back from one. Importing first shows a
//! preview (`preview_backup`) and then merges what the person picked (`apply_backup`): nothing
//! that is already here is replaced, except boosts when asked. Passwords, cookies, history and
//! open tabs are never exported.

use super::*;
use crate::state::{clean_pattern, Boost, LinkRule, SpaceSchedule, BOOSTS_MAX, SCHEDULES_MAX};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

const FORMAT: &str = "poof-backup";
const VERSION: u32 = 1;
/// Biggest backup file read (the UI checks too).
pub(super) const BACKUP_MAX_BYTES: usize = 8 << 20;
const SPACES_MAX: usize = 100;
const TABS_MAX: usize = 2000;
const FAVORITES_MAX: usize = 500;
const RULES_MAX: usize = 200;
const DEFAULT_COLOR: &str = "#6dc5e2";

#[derive(Serialize, Deserialize, Default)]
pub(super) struct Backup {
    #[serde(default)]
    format: String,
    #[serde(default)]
    version: u32,
    #[serde(default)]
    created: u64,
    #[serde(default)]
    profiles: Vec<BProfile>,
    #[serde(default)]
    spaces: Vec<BSpace>,
    #[serde(default)]
    favorites: Vec<BTab>,
    #[serde(default)]
    boosts: Vec<Boost>,
    #[serde(default)]
    link_rules: Vec<BRule>,
    #[serde(default)]
    link_fallback: Option<RuleTarget>,
    #[serde(default)]
    shortcuts: HashMap<String, String>,
    #[serde(default)]
    schedules: Vec<SpaceSchedule>,
}

/// Ids inside the file (`id`, `profile`, `space`, `folder`) only link its parts together.
#[derive(Serialize, Deserialize, Clone)]
struct BProfile {
    id: String,
    name: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct BSpace {
    id: String,
    profile: String,
    name: String,
    icon: String,
    color: String,
    #[serde(default)]
    folders: Vec<BFolder>,
    #[serde(default)]
    tabs: Vec<BTab>,
}

#[derive(Serialize, Deserialize, Clone)]
struct BFolder {
    id: String,
    name: String,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    collapsed: bool,
    #[serde(default)]
    order: usize,
}

#[derive(Serialize, Deserialize, Clone)]
struct BTab {
    url: String,
    #[serde(default)]
    title: String,
    /// "pinned" or "normal" (a tab inside a folder of the unpinned list).
    #[serde(default)]
    kind: String,
    #[serde(default)]
    folder: Option<String>,
    /// Favorites only.
    #[serde(default)]
    profile: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct BRule {
    matches: RuleMatch,
    pattern: String,
    target: RuleTarget,
}

/// The parsed file waiting for the person's choices.
pub(super) type PendingBackup = Option<Box<Backup>>;

#[derive(Deserialize, Default)]
pub(super) struct ApplyChoices {
    #[serde(default)]
    pub spaces: Vec<usize>,
    #[serde(default)]
    pub favorites: bool,
    #[serde(default)]
    pub boosts: bool,
    #[serde(default)]
    pub replace_boosts: bool,
    #[serde(default)]
    pub links: bool,
    #[serde(default)]
    pub shortcuts: bool,
    #[serde(default)]
    pub schedules: bool,
    /// What to do with a space that already exists: "merge", "separate" or "skip".
    #[serde(default)]
    pub existing: String,
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// `YYYY-MM-DD` of a unix time (UTC; only used in a file name).
fn date_of(secs: u64) -> String {
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, d)
}

impl Browser {
    fn report_backup(&self, function: &str, value: Value) {
        self.call_sidebar(function, &value);
    }

    /// Writes the chosen categories to a `.poof` file in Downloads and shows it.
    pub(super) fn export_backup(&mut self, categories: &[String]) {
        let want = |c: &str| categories.iter().any(|x| x == c);
        if categories.is_empty() {
            return self.report_backup(
                "__backupDone",
                json!({ "ok": false, "message": "Choose what to export." }),
            );
        }
        let mut b = Backup {
            format: FORMAT.into(),
            version: VERSION,
            created: unix_now(),
            ..Backup::default()
        };
        let profile_ref = |id: &str| format!("p-{id}");
        for profile in &self.p.profiles {
            b.profiles.push(BProfile {
                id: profile_ref(&profile.id),
                name: profile.name.clone(),
            });
        }
        // Every space is listed (rules and schedules point at them); its content only when asked.
        for sp in &self.p.spaces {
            let mut space = BSpace {
                id: format!("s-{}", sp.id),
                profile: profile_ref(&sp.profile_id),
                name: sp.name.clone(),
                icon: sp.icon.clone(),
                color: sp.color.clone(),
                folders: Vec::new(),
                tabs: Vec::new(),
            };
            if want("spaces") {
                let folders: Vec<&TabFolder> = self
                    .p
                    .folders
                    .iter()
                    .filter(|f| f.space_id == sp.id && f.live.is_none())
                    .collect();
                space.folders = folders
                    .iter()
                    .map(|f| BFolder {
                        id: format!("f-{}", f.id),
                        name: f.name.clone(),
                        pinned: f.pinned,
                        collapsed: f.collapsed,
                        order: f.order,
                    })
                    .collect();
                space.tabs = self
                    .tabs
                    .iter()
                    .filter(|t| t.space_id.as_deref() == Some(sp.id.as_str()))
                    .filter(|t| {
                        t.kind == Kind::Pinned
                            || t.folder_id
                                .as_ref()
                                .is_some_and(|fid| folders.iter().any(|f| &f.id == fid))
                    })
                    .filter(|t| ok_url(&t.url, 4096, false))
                    .map(|t| BTab {
                        url: t.url.clone(),
                        title: clip(t.title.trim(), 300),
                        kind: if t.kind == Kind::Pinned {
                            "pinned"
                        } else {
                            "normal"
                        }
                        .into(),
                        folder: t.folder_id.as_ref().map(|f| format!("f-{f}")),
                        profile: None,
                    })
                    .collect();
            }
            b.spaces.push(space);
        }
        if want("favorites") {
            b.favorites = self
                .tabs
                .iter()
                .filter(|t| t.kind == Kind::Favorite && ok_url(&t.url, 4096, false))
                .map(|t| BTab {
                    url: t.url.clone(),
                    title: clip(t.title.trim(), 300),
                    kind: "favorite".into(),
                    folder: None,
                    profile: Some(profile_ref(&t.profile_id)),
                })
                .collect();
        }
        if want("boosts") {
            b.boosts = self.p.boosts.clone();
        }
        let target_ref = |t: &RuleTarget| match t {
            RuleTarget::Space(id) => RuleTarget::Space(format!("s-{id}")),
            RuleTarget::Profile(id) => RuleTarget::Profile(profile_ref(id)),
        };
        if want("links") {
            b.link_rules = self
                .p
                .link_rules
                .iter()
                .map(|r| BRule {
                    matches: r.matches,
                    pattern: r.pattern.clone(),
                    target: target_ref(&r.target),
                })
                .collect();
            b.link_fallback = self.p.link_fallback.as_ref().map(target_ref);
        }
        if want("shortcuts") {
            b.shortcuts = self.p.shortcuts.clone();
        }
        if want("schedules") {
            b.schedules = self
                .p
                .schedules
                .iter()
                .map(|s| SpaceSchedule {
                    start: s.start.clone(),
                    end: s.end.clone(),
                    space: format!("s-{}", s.space),
                })
                .collect();
        }

        let text =
            match serde_json::to_string_pretty(&b) {
                Ok(t) => t,
                Err(e) => return self.report_backup(
                    "__backupDone",
                    json!({ "ok": false, "message": format!("Couldn't write the backup: {e}") }),
                ),
            };
        let dir = dirs::download_dir().unwrap_or_else(|| self.root.clone());
        let wanted = dir.join(format!("poof-backup-{}.poof", date_of(b.created)));
        let path = unique_path(&wanted, &HashSet::new());
        match std::fs::write(&path, text) {
            Ok(()) => {
                reveal_in_file_manager(&path);
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                self.report_backup(
                    "__backupDone",
                    json!({ "ok": true, "message": format!("Saved {name} to your Downloads folder.") }),
                );
            }
            Err(e) => self.report_backup(
                "__backupDone",
                json!({ "ok": false, "message": format!("Couldn't save the backup: {e}") }),
            ),
        }
    }

    fn existing_profile(&self, name: &str) -> Option<&Profile> {
        self.p
            .profiles
            .iter()
            .find(|p| p.name.to_lowercase() == name.trim().to_lowercase())
    }

    fn existing_space(&self, profile_name: &str, name: &str) -> Option<&Space> {
        let profile = self.existing_profile(profile_name)?;
        self.p.spaces.iter().find(|s| {
            s.profile_id == profile.id && s.name.to_lowercase() == name.trim().to_lowercase()
        })
    }

    /// Reads a backup and tells the sidebar what is in it. Nothing is changed.
    pub(super) fn preview_backup(&mut self, data: &str) {
        let fail = |this: &Self, message: &str| {
            this.report_backup(
                "__backupPreview",
                json!({ "ok": false, "message": message }),
            )
        };
        if data.len() > BACKUP_MAX_BYTES {
            return fail(self, "That file is too large to be a backup.");
        }
        let mut b: Backup = match serde_json::from_str(data) {
            Ok(b) => b,
            Err(_) => return fail(self, "That isn't a poof backup file."),
        };
        if b.format != FORMAT {
            return fail(self, "That isn't a poof backup file.");
        }
        if b.version == 0 || b.version > VERSION {
            return fail(
                self,
                "This backup was made by a newer poof. Update poof to read it.",
            );
        }
        b.spaces.truncate(SPACES_MAX);
        b.favorites.truncate(FAVORITES_MAX);
        b.link_rules.truncate(RULES_MAX);
        b.schedules.truncate(SCHEDULES_MAX);
        b.boosts = std::mem::take(&mut b.boosts)
            .into_iter()
            .filter_map(Boost::cleaned)
            .take(BOOSTS_MAX)
            .collect();
        let profile_name = |id: &str| {
            b.profiles
                .iter()
                .find(|p| p.id == id)
                .map(|p| clip(p.name.trim(), 40))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "Imported".into())
        };

        let spaces: Vec<Value> = b
            .spaces
            .iter()
            .enumerate()
            .map(|(i, s)| {
                let pname = profile_name(&s.profile);
                let here = self.existing_space(&pname, &s.name);
                let present: HashSet<&str> = here
                    .map(|h| {
                        self.tabs
                            .iter()
                            .filter(|t| t.space_id.as_deref() == Some(h.id.as_str()))
                            .map(|t| t.url.as_str())
                            .collect()
                    })
                    .unwrap_or_default();
                let new_tabs = s
                    .tabs
                    .iter()
                    .filter(|t| !present.contains(t.url.as_str()))
                    .count();
                json!({
                    "key": i, "name": clip(s.name.trim(), 40), "icon": s.icon, "color": s.color,
                    "profile": pname, "tabs": s.tabs.len(), "folders": s.folders.len(),
                    "exists": here.is_some(), "new_tabs": new_tabs,
                })
            })
            .collect();
        let (mut boosts_new, mut boosts_same, mut boosts_changed) = (0, 0, 0);
        for boost in &b.boosts {
            match self.p.boosts.iter().find(|x| x.domain == boost.domain) {
                None => boosts_new += 1,
                Some(x) if x == boost => boosts_same += 1,
                Some(_) => boosts_changed += 1,
            }
        }
        let preview = json!({
            "ok": true,
            "created": b.created,
            "spaces": spaces,
            "has_space_content": b.spaces.iter().any(|s| !s.tabs.is_empty() || !s.folders.is_empty()),
            "favorites": b.favorites.len(),
            "boosts": { "total": b.boosts.len(), "new": boosts_new, "same": boosts_same, "changed": boosts_changed },
            "links": b.link_rules.len(),
            "shortcuts": b.shortcuts.len(),
            "schedules": b.schedules.len(),
        });
        self.pending_backup = Some(Box::new(b));
        self.report_backup("__backupPreview", preview);
    }

    /// Merges the previewed backup, as chosen. Returns through `__backupDone`.
    pub(super) fn apply_backup(&mut self, choices: ApplyChoices) {
        let Some(b) = self.pending_backup.take() else {
            return self.report_backup(
                "__backupDone",
                json!({ "ok": false, "message": "Choose a backup file first." }),
            );
        };
        let mut added_spaces = 0;
        let mut merged_spaces = 0;
        let mut added_tabs = 0;
        let mut added_profiles = 0;
        let mut added_folders = 0;
        let mut profile_map: HashMap<String, String> = HashMap::new(); // file ref -> profile id
        let mut space_map: HashMap<String, String> = HashMap::new(); // file ref -> space id

        let mut profile_for = |this: &mut Self, file_ref: &str, added: &mut usize| -> String {
            if let Some(id) = profile_map.get(file_ref) {
                return id.clone();
            }
            let name = b
                .profiles
                .iter()
                .find(|p| p.id == file_ref)
                .map(|p| clip(p.name.trim(), 40))
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| "Imported".into());
            let id = match this.existing_profile(&name) {
                Some(p) => p.id.clone(),
                None => {
                    let profile = Profile::new(name);
                    let id = profile.id.clone();
                    this.p.profiles.push(profile);
                    *added += 1;
                    id
                }
            };
            profile_map.insert(file_ref.to_string(), id.clone());
            id
        };

        // Spaces (and what is in them).
        for (index, space) in b.spaces.iter().enumerate() {
            let selected = choices.spaces.contains(&index);
            let pname = b
                .profiles
                .iter()
                .find(|p| p.id == space.profile)
                .map(|p| clip(p.name.trim(), 40))
                .unwrap_or_default();
            let existing = self
                .existing_space(&pname, &space.name)
                .map(|s| s.id.clone());
            if !selected {
                // Not imported, but rules and schedules may still point at the one that is here.
                if let Some(id) = existing {
                    space_map.insert(space.id.clone(), id);
                }
                continue;
            }
            let policy = if existing.is_some() {
                choices.existing.as_str()
            } else {
                "new"
            };
            if policy == "skip" {
                if let Some(id) = existing {
                    space_map.insert(space.id.clone(), id);
                }
                continue;
            }
            let profile_id = profile_for(self, &space.profile, &mut added_profiles);
            let space_id = match (policy, existing) {
                ("merge", Some(id)) => {
                    merged_spaces += 1;
                    id
                }
                _ => {
                    if self.p.spaces.len() >= SPACES_MAX {
                        continue;
                    }
                    let base = clip(space.name.trim(), 40);
                    let base = if base.is_empty() {
                        "Space".to_string()
                    } else {
                        base
                    };
                    let mut name = base.clone();
                    let mut n = 2;
                    while self.p.spaces.iter().any(|s| {
                        s.profile_id == profile_id && s.name.to_lowercase() == name.to_lowercase()
                    }) {
                        name = format!("{base} ({n})");
                        n += 1;
                    }
                    let id = new_id();
                    self.p.spaces.push(Space {
                        id: id.clone(),
                        profile_id: profile_id.clone(),
                        name,
                        icon: if valid_icon(&space.icon) {
                            space.icon.clone()
                        } else {
                            "house".into()
                        },
                        color: if ok_color(&space.color) {
                            space.color.clone()
                        } else {
                            DEFAULT_COLOR.into()
                        },
                    });
                    added_spaces += 1;
                    id
                }
            };
            space_map.insert(space.id.clone(), space_id.clone());

            // Folders: one with the same name and kind is reused, otherwise made.
            let mut folder_ids: HashMap<&str, String> = HashMap::new();
            for f in &space.folders {
                let name = clip(f.name.trim(), 40);
                let name = if name.is_empty() {
                    "Folder".to_string()
                } else {
                    name
                };
                let same = self.p.folders.iter().find(|x| {
                    x.space_id == space_id
                        && x.live.is_none()
                        && x.pinned == f.pinned
                        && x.name.to_lowercase() == name.to_lowercase()
                });
                let id = match same {
                    Some(x) => x.id.clone(),
                    None => {
                        let id = new_id();
                        self.p.folders.push(TabFolder {
                            id: id.clone(),
                            space_id: space_id.clone(),
                            name,
                            collapsed: f.collapsed,
                            pinned: f.pinned,
                            order: f.order,
                            live: None,
                        });
                        added_folders += 1;
                        id
                    }
                };
                folder_ids.insert(f.id.as_str(), id);
            }
            let mut present: HashSet<String> = self
                .tabs
                .iter()
                .filter(|t| t.space_id.as_deref() == Some(space_id.as_str()))
                .map(|t| t.url.clone())
                .collect();
            for t in &space.tabs {
                if added_tabs >= TABS_MAX
                    || !ok_url(&t.url, 4096, false)
                    || !present.insert(t.url.clone())
                {
                    continue;
                }
                let folder = t.folder.as_deref().and_then(|f| folder_ids.get(f)).cloned();
                if t.folder.is_some() && folder.is_none() {
                    continue; // its folder is not in the file
                }
                let saved = Saved {
                    id: new_id(),
                    profile_id: profile_for(self, &space.profile, &mut added_profiles),
                    space_id: Some(space_id.clone()),
                    kind: if t.kind == "normal" {
                        Kind::Normal
                    } else {
                        Kind::Pinned
                    },
                    url: t.url.clone(),
                    title: clip(t.title.trim(), 300),
                    custom_title: None,
                    keep_awake: false,
                    favicon: None,
                    folder_id: folder,
                };
                self.tabs.push(Tab::from_saved(&saved));
                added_tabs += 1;
            }
        }

        // Favorites (shared by the spaces of one profile).
        let mut added_favorites = 0;
        if choices.favorites {
            for t in &b.favorites {
                let Some(file_profile) = t.profile.as_deref() else {
                    continue;
                };
                if added_favorites >= FAVORITES_MAX || !ok_url(&t.url, 4096, false) {
                    continue;
                }
                let profile_id = profile_for(self, file_profile, &mut added_profiles);
                if self.tabs.iter().any(|x| {
                    x.kind == Kind::Favorite && x.profile_id == profile_id && x.url == t.url
                }) {
                    continue;
                }
                let saved = Saved {
                    id: new_id(),
                    profile_id,
                    space_id: None,
                    kind: Kind::Favorite,
                    url: t.url.clone(),
                    title: clip(t.title.trim(), 300),
                    custom_title: None,
                    keep_awake: false,
                    favicon: None,
                    folder_id: None,
                };
                self.tabs.push(Tab::from_saved(&saved));
                added_favorites += 1;
            }
        }

        // Boosts: yours stay unless you asked to replace the ones for the same sites.
        let (mut boosts_added, mut boosts_replaced) = (0, 0);
        if choices.boosts {
            for boost in b.boosts.iter().cloned() {
                match self.p.boosts.iter().position(|x| x.domain == boost.domain) {
                    None if self.p.boosts.len() < BOOSTS_MAX => {
                        self.p.boosts.push(boost);
                        boosts_added += 1;
                    }
                    Some(i) if choices.replace_boosts && self.p.boosts[i] != boost => {
                        self.p.boosts[i] = boost;
                        boosts_replaced += 1;
                    }
                    _ => {}
                }
            }
        }

        // Link rules and schedules need the spaces they point at.
        let map_target = |t: &RuleTarget,
                          spaces: &HashMap<String, String>,
                          profiles: &HashMap<String, String>| match t {
            RuleTarget::Space(id) => spaces.get(id).map(|s| RuleTarget::Space(s.clone())),
            RuleTarget::Profile(id) => profiles.get(id).map(|p| RuleTarget::Profile(p.clone())),
        };
        let mut rules_added = 0;
        if choices.links {
            for r in &b.link_rules {
                let Some(pattern) = clean_pattern(&r.pattern, r.matches) else {
                    continue;
                };
                let Some(target) = map_target(&r.target, &space_map, &profile_map) else {
                    continue;
                };
                let rule = LinkRule {
                    id: new_id(),
                    matches: r.matches,
                    pattern,
                    target,
                };
                let dup = self.p.link_rules.iter().any(|x| {
                    x.matches == rule.matches
                        && x.pattern == rule.pattern
                        && x.target == rule.target
                });
                if !dup && self.p.link_rules.len() < RULES_MAX {
                    self.p.link_rules.push(rule);
                    rules_added += 1;
                }
            }
            if self.p.link_fallback.is_none() {
                self.p.link_fallback = b
                    .link_fallback
                    .as_ref()
                    .and_then(|t| map_target(t, &space_map, &profile_map));
            }
            self.p.prune_link_rules();
        }
        let mut schedules_added = 0;
        if choices.schedules {
            for s in &b.schedules {
                let Some(space) = space_map.get(&s.space) else {
                    continue;
                };
                let entry = SpaceSchedule {
                    start: s.start.clone(),
                    end: s.end.clone(),
                    space: space.clone(),
                };
                if self.p.schedules.len() < SCHEDULES_MAX
                    && !self.p.schedules.contains(&entry)
                    && entry.is_valid()
                {
                    self.p.schedules.push(entry);
                    schedules_added += 1;
                }
            }
        }
        let mut shortcuts_set = 0;
        if choices.shortcuts {
            for (id, chord) in &b.shortcuts {
                if !matches!(
                    shortcuts::assign(&mut self.p.shortcuts, id, Some(chord)),
                    shortcuts::Assigned::Invalid
                ) {
                    shortcuts_set += 1;
                }
            }
            self.shortcuts_changed();
        }

        self.save();
        self.push_state();
        let plural =
            |n: usize, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
        let mut parts = Vec::new();
        for (n, one, many) in [
            (added_profiles, "profile", "profiles"),
            (added_spaces, "new space", "new spaces"),
            (merged_spaces, "space merged", "spaces merged"),
            (added_folders, "folder", "folders"),
            (added_tabs, "tab", "tabs"),
            (added_favorites, "favorite", "favorites"),
            (boosts_added, "boost", "boosts"),
            (boosts_replaced, "boost replaced", "boosts replaced"),
            (rules_added, "link rule", "link rules"),
            (schedules_added, "schedule", "schedules"),
            (shortcuts_set, "shortcut", "shortcuts"),
        ] {
            if n > 0 {
                parts.push(plural(n, one, many));
            }
        }
        let message = if parts.is_empty() {
            "Nothing new to import.".to_string()
        } else {
            format!("Imported {}.", parts.join(", "))
        };
        self.report_backup("__backupDone", json!({ "ok": true, "message": message }));
    }
}
