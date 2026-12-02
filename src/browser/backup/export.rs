//! Writing the chosen categories to a `.poof` file.

use super::*;

impl Browser {
    /// Writes the chosen categories to a `.poof` file in Downloads and shows it.
    pub(in crate::browser) fn export_backup(&mut self, categories: &[String]) {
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
}
