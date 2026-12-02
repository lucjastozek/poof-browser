//! Spaces of a backup: the space itself, its folders and its tabs.

use super::*;

impl Browser {
    /// Imports one space with its folders and tabs, if it was chosen.
    pub(super) fn restore_space(&mut self, import: &mut Import, index: usize, space: &BSpace) {
        let profile_name = import
            .backup
            .profiles
            .iter()
            .find(|p| p.id == space.profile)
            .map(|p| clip(p.name.trim(), 40))
            .unwrap_or_default();
        let existing = self
            .existing_space(&profile_name, &space.name)
            .map(|s| s.id.clone());
        let policy = if existing.is_some() {
            import.choices.existing.as_str()
        } else {
            "new"
        };
        // A space that is not imported may still be the target of rules and schedules.
        if !import.choices.spaces.contains(&index) || policy == "skip" {
            if let Some(id) = existing {
                import.ids.spaces.insert(space.id.clone(), id);
            }
            return;
        }
        let profile_id = self.profile_for(import, &space.profile);
        let space_id = match (policy, existing) {
            ("merge", Some(id)) => {
                import.tally.merged_spaces += 1;
                id
            }
            _ => {
                if self.p.spaces.len() >= SPACES_MAX {
                    return;
                }
                import.tally.spaces += 1;
                self.create_space(space, &profile_id)
            }
        };
        import.ids.spaces.insert(space.id.clone(), space_id.clone());
        let folder_ids = self.restore_folders(import, space, &space_id);
        self.restore_tabs(import, space, &space_id, &folder_ids);
    }

    /// Creates a space, renamed with a number if its name is already taken in the profile.
    pub(super) fn create_space(&mut self, space: &BSpace, profile_id: &str) -> String {
        let base = clip(space.name.trim(), 40);
        let base = if base.is_empty() {
            "Space".to_string()
        } else {
            base
        };
        let taken = |this: &Self, name: &str| {
            this.p
                .spaces
                .iter()
                .any(|s| s.profile_id == profile_id && s.name.to_lowercase() == name.to_lowercase())
        };
        let mut name = base.clone();
        let mut n = 2;
        while taken(self, &name) {
            name = format!("{base} ({n})");
            n += 1;
        }
        let id = new_id();
        self.p.spaces.push(Space {
            id: id.clone(),
            profile_id: profile_id.to_string(),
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
        id
    }

    /// Folders of a space: one with the same name and kind is reused, otherwise made.
    /// Returns the ids here, by folder id in the file.
    pub(super) fn restore_folders(
        &mut self,
        import: &mut Import,
        space: &BSpace,
        space_id: &str,
    ) -> HashMap<String, String> {
        let mut folder_ids = HashMap::new();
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
                        space_id: space_id.to_string(),
                        name,
                        collapsed: f.collapsed,
                        pinned: f.pinned,
                        order: f.order,
                        live: None,
                    });
                    import.tally.folders += 1;
                    id
                }
            };
            folder_ids.insert(f.id.clone(), id);
        }
        folder_ids
    }

    /// Tabs of a space, skipping addresses the space already has and tabs whose folder is not in
    /// the file.
    pub(super) fn restore_tabs(
        &mut self,
        import: &mut Import,
        space: &BSpace,
        space_id: &str,
        folder_ids: &HashMap<String, String>,
    ) {
        let mut present: HashSet<String> = self
            .tabs
            .iter()
            .filter(|t| t.space_id.as_deref() == Some(space_id))
            .map(|t| t.url.clone())
            .collect();
        for t in &space.tabs {
            if import.tally.tabs >= TABS_MAX
                || !ok_url(&t.url, 4096, false)
                || !present.insert(t.url.clone())
            {
                continue;
            }
            let folder = t.folder.as_deref().and_then(|f| folder_ids.get(f)).cloned();
            if t.folder.is_some() && folder.is_none() {
                continue;
            }
            let saved = Saved {
                id: new_id(),
                profile_id: self.profile_for(import, &space.profile),
                space_id: Some(space_id.to_string()),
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
            import.tally.tabs += 1;
        }
    }
}
