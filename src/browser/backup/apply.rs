//! Merging a previewed backup into the browser, one category at a time. Nothing that already
//! exists is replaced, except boosts when asked.

use super::*;

mod spaces;

/// What one import added, for the closing message.
#[derive(Default)]
struct Tally {
    profiles: usize,
    spaces: usize,
    merged_spaces: usize,
    folders: usize,
    tabs: usize,
    favorites: usize,
    boosts_added: usize,
    boosts_replaced: usize,
    rules: usize,
    schedules: usize,
    shortcuts: usize,
}

impl Tally {
    fn message(&self) -> String {
        let counts = [
            (self.profiles, "profile", "profiles"),
            (self.spaces, "new space", "new spaces"),
            (self.merged_spaces, "space merged", "spaces merged"),
            (self.folders, "folder", "folders"),
            (self.tabs, "tab", "tabs"),
            (self.favorites, "favorite", "favorites"),
            (self.boosts_added, "boost", "boosts"),
            (self.boosts_replaced, "boost replaced", "boosts replaced"),
            (self.rules, "link rule", "link rules"),
            (self.schedules, "schedule", "schedules"),
            (self.shortcuts, "shortcut", "shortcuts"),
        ];
        let parts: Vec<String> = counts
            .into_iter()
            .filter(|(n, ..)| *n > 0)
            .map(|(n, one, many)| format!("{n} {}", if n == 1 { one } else { many }))
            .collect();
        if parts.is_empty() {
            "Nothing new to import.".to_string()
        } else {
            format!("Imported {}.", parts.join(", "))
        }
    }
}

/// Ids in the file, mapped to the profiles and spaces they became here.
#[derive(Default)]
struct IdMaps {
    profiles: HashMap<String, String>,
    spaces: HashMap<String, String>,
}

/// Everything one import reads from and writes to besides the browser itself.
struct Import<'a> {
    backup: &'a Backup,
    choices: &'a ApplyChoices,
    ids: IdMaps,
    tally: Tally,
}

impl Browser {
    /// Merges the previewed backup, as chosen. Returns through `__backupDone`.
    pub(in crate::browser) fn apply_backup(&mut self, choices: ApplyChoices) {
        let Some(backup) = self.pending_backup.take() else {
            return self.report_backup(
                "__backupDone",
                json!({ "ok": false, "message": "Choose a backup file first." }),
            );
        };
        let mut import = Import {
            backup: &backup,
            choices: &choices,
            ids: IdMaps::default(),
            tally: Tally::default(),
        };
        for (index, space) in backup.spaces.iter().enumerate() {
            self.restore_space(&mut import, index, space);
        }
        if choices.favorites {
            self.restore_favorites(&mut import);
        }
        if choices.boosts {
            self.restore_boosts(&mut import);
        }
        if choices.links {
            self.restore_link_rules(&mut import);
        }
        if choices.schedules {
            self.restore_schedules(&mut import);
        }
        if choices.shortcuts {
            self.restore_shortcuts(&mut import);
        }
        self.save();
        self.push_state();
        let message = import.tally.message();
        self.report_backup("__backupDone", json!({ "ok": true, "message": message }));
    }

    /// The profile here for a profile of the file: the one with that name, else a new one.
    fn profile_for(&mut self, import: &mut Import, file_ref: &str) -> String {
        if let Some(id) = import.ids.profiles.get(file_ref) {
            return id.clone();
        }
        let name = import
            .backup
            .profiles
            .iter()
            .find(|p| p.id == file_ref)
            .map(|p| clip(p.name.trim(), 40))
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "Imported".into());
        let id = match self.existing_profile(&name) {
            Some(p) => p.id.clone(),
            None => {
                let profile = Profile::new(name);
                let id = profile.id.clone();
                self.p.profiles.push(profile);
                import.tally.profiles += 1;
                id
            }
        };
        import.ids.profiles.insert(file_ref.to_string(), id.clone());
        id
    }

    /// Favorites are shared by the spaces of one profile.
    fn restore_favorites(&mut self, import: &mut Import) {
        for t in &import.backup.favorites {
            let Some(file_profile) = t.profile.as_deref() else {
                continue;
            };
            if import.tally.favorites >= FAVORITES_MAX || !ok_url(&t.url, 4096, false) {
                continue;
            }
            let profile_id = self.profile_for(import, file_profile);
            let known = self
                .tabs
                .iter()
                .any(|x| x.kind == Kind::Favorite && x.profile_id == profile_id && x.url == t.url);
            if known {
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
            import.tally.favorites += 1;
        }
    }

    /// Boosts: yours stay unless you asked to replace the ones for the same sites.
    fn restore_boosts(&mut self, import: &mut Import) {
        for boost in import.backup.boosts.iter().cloned() {
            match self.p.boosts.iter().position(|x| x.domain == boost.domain) {
                None if self.p.boosts.len() < BOOSTS_MAX => {
                    self.p.boosts.push(boost);
                    import.tally.boosts_added += 1;
                }
                Some(i) if import.choices.replace_boosts && self.p.boosts[i] != boost => {
                    self.p.boosts[i] = boost;
                    import.tally.boosts_replaced += 1;
                }
                _ => {}
            }
        }
    }

    /// Link rules and the fallback; both need the spaces and profiles they point at.
    fn restore_link_rules(&mut self, import: &mut Import) {
        for r in &import.backup.link_rules {
            let Some(pattern) = clean_pattern(&r.pattern, r.matches) else {
                continue;
            };
            let Some(target) = import.ids.target(&r.target) else {
                continue;
            };
            let rule = LinkRule {
                id: new_id(),
                matches: r.matches,
                pattern,
                target,
            };
            let known = self.p.link_rules.iter().any(|x| {
                x.matches == rule.matches && x.pattern == rule.pattern && x.target == rule.target
            });
            if !known && self.p.link_rules.len() < RULES_MAX {
                self.p.link_rules.push(rule);
                import.tally.rules += 1;
            }
        }
        if self.p.link_fallback.is_none() {
            self.p.link_fallback = import
                .backup
                .link_fallback
                .as_ref()
                .and_then(|t| import.ids.target(t));
        }
        self.p.prune_link_rules();
    }

    /// Schedules need the space they switch to.
    fn restore_schedules(&mut self, import: &mut Import) {
        for s in &import.backup.schedules {
            let Some(space) = import.ids.spaces.get(&s.space) else {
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
                import.tally.schedules += 1;
            }
        }
    }

    fn restore_shortcuts(&mut self, import: &mut Import) {
        for (id, chord) in &import.backup.shortcuts {
            let assigned = shortcuts::assign(&mut self.p.shortcuts, id, Some(chord));
            if !matches!(assigned, shortcuts::Assigned::Invalid) {
                import.tally.shortcuts += 1;
            }
        }
        self.shortcuts_changed();
    }
}

impl IdMaps {
    /// A link target of the file, pointed at what it became here; `None` if it was not imported.
    fn target(&self, target: &RuleTarget) -> Option<RuleTarget> {
        match target {
            RuleTarget::Space(id) => self.spaces.get(id).map(|s| RuleTarget::Space(s.clone())),
            RuleTarget::Profile(id) => self
                .profiles
                .get(id)
                .map(|p| RuleTarget::Profile(p.clone())),
        }
    }
}
