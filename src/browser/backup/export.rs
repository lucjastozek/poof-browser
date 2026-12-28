//! Writing the chosen categories to a `.poof` file.

use super::*;

/// Whether a category was picked for export.
fn wants(categories: &[String], name: &str) -> bool {
    categories.iter().any(|c| c == name)
}

fn profile_ref(id: &str) -> String {
    format!("p-{id}")
}

fn target_ref(target: &RuleTarget) -> RuleTarget {
    match target {
        RuleTarget::Space(id) => RuleTarget::Space(format!("s-{id}")),
        RuleTarget::Profile(id) => RuleTarget::Profile(profile_ref(id)),
    }
}

impl Browser {
    /// Writes the chosen categories to a `.poof` file in Downloads and shows it.
    pub(in crate::browser) fn export_backup(&mut self, categories: &[String]) {
        if categories.is_empty() {
            return self.report_backup(
                "__backupDone",
                json!({ "ok": false, "message": "Choose what to export." }),
            );
        }
        let b = self.build_backup(categories);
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

    fn build_backup(&self, categories: &[String]) -> Backup {
        let mut b = Backup {
            format: FORMAT.into(),
            version: VERSION,
            created: unix_now(),
            ..Backup::default()
        };
        for profile in &self.p.profiles {
            b.profiles.push(BProfile {
                id: profile_ref(&profile.id),
                name: profile.name.clone(),
            });
        }
        // Every space is listed (rules and schedules point at them); its content only when asked.
        for sp in &self.p.spaces {
            b.spaces
                .push(self.backup_space(sp, wants(categories, "spaces")));
        }
        if wants(categories, "favorites") {
            b.favorites = self.backup_favorites();
        }
        if wants(categories, "boosts") {
            b.boosts = self.p.boosts.clone();
        }
        if wants(categories, "links") {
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
        if wants(categories, "shortcuts") {
            b.shortcuts = self.p.shortcuts.clone();
        }
        if wants(categories, "schedules") {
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
        b
    }

    /// One space; its folders and tabs are included only when `with_content` is set.
    fn backup_space(&self, sp: &Space, with_content: bool) -> BSpace {
        let mut space = BSpace {
            id: format!("s-{}", sp.id),
            profile: profile_ref(&sp.profile_id),
            name: sp.name.clone(),
            icon: sp.icon.clone(),
            color: sp.color.clone(),
            folders: Vec::new(),
            tabs: Vec::new(),
        };
        if !with_content {
            return space;
        }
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
        space
    }

    fn backup_favorites(&self) -> Vec<BTab> {
        self.tabs
            .iter()
            .filter(|t| t.kind == Kind::Favorite && ok_url(&t.url, 4096, false))
            .map(|t| BTab {
                url: t.url.clone(),
                title: clip(t.title.trim(), 300),
                kind: "favorite".into(),
                folder: None,
                profile: Some(profile_ref(&t.profile_id)),
            })
            .collect()
    }
}
