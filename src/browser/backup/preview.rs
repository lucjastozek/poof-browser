//! Reading a backup file and telling the sidebar what is in it.

use super::*;

/// The name of a profile in the backup, or "Imported" when the file does not name a usable one.
fn profile_label(profiles: &[BProfile], id: &str) -> String {
    profiles
        .iter()
        .find(|p| p.id == id)
        .map(|p| clip(p.name.trim(), 40))
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "Imported".into())
}

impl Browser {
    /// Reads a backup and tells the sidebar what is in it. Nothing is changed.
    pub(in crate::browser) fn preview_backup(&mut self, data: &str) {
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
        let spaces: Vec<Value> = b
            .spaces
            .iter()
            .enumerate()
            .map(|(i, s)| self.space_row(i, s, &b.profiles))
            .collect();
        let (boosts_new, boosts_same, boosts_changed) = self.boost_counts(&b.boosts);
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

    /// One space of the backup as a row for the sidebar: whether it exists here, and how many of
    /// its tabs are new.
    fn space_row(&self, index: usize, s: &BSpace, profiles: &[BProfile]) -> Value {
        let pname = profile_label(profiles, &s.profile);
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
            "key": index, "name": clip(s.name.trim(), 40), "icon": s.icon, "color": s.color,
            "profile": pname, "tabs": s.tabs.len(), "folders": s.folders.len(),
            "exists": here.is_some(), "new_tabs": new_tabs,
        })
    }

    /// How many of the backup's boosts are new, identical to one here, or differ from it.
    fn boost_counts(&self, incoming: &[Boost]) -> (usize, usize, usize) {
        let (mut new, mut same, mut changed) = (0, 0, 0);
        for boost in incoming {
            match self.p.boosts.iter().find(|x| x.domain == boost.domain) {
                None => new += 1,
                Some(x) if x == boost => same += 1,
                Some(_) => changed += 1,
            }
        }
        (new, same, changed)
    }
}
