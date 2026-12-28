//! Undoable versions of the list and space commands: unpinning, deleting a folder, removing a file
//! from the sidebar, deleting a space. Each one pushes its entry on the undo stack (see `undo.rs`).

use super::undo::{name_of, ClosedTab, Undo, LABEL_NAME_MAX};
use super::*;
use crate::state::{LinkRule, SidebarFile};

impl Browser {
    /// Unpin / remove from favorites.
    pub(super) fn unset_kind_undoable(&mut self, id: &str) {
        let Some(t) = self.tabs.iter().find(|t| t.id == id) else {
            return;
        };
        if t.kind == Kind::Normal {
            return;
        }
        let (kind, space_id, home) = (t.kind, t.space_id.clone(), t.home.clone());
        let label = if kind == Kind::Favorite {
            format!(
                "Removed “{}” from favorites",
                name_of(t.display_title(), &t.url)
            )
        } else {
            format!("Unpinned “{}”", name_of(t.display_title(), &t.url))
        };
        self.set_kind(id, Kind::Normal);
        self.push_undo(
            label,
            Undo::Kind {
                id: id.to_string(),
                kind,
                space_id,
                home,
            },
        );
    }

    pub(super) fn delete_folder_undoable(&mut self, id: &str) {
        let Some(folder) = self
            .p
            .folders
            .iter()
            .find(|f| f.id == id && f.space_id == self.p.current_space)
            .cloned()
        else {
            return;
        };
        let members: Vec<String> = self
            .tabs
            .iter()
            .filter(|t| t.folder_id.as_deref() == Some(id))
            .map(|t| t.id.clone())
            .collect();
        let files: Vec<String> = self
            .p
            .files
            .iter()
            .filter(|f| f.folder_id.as_deref() == Some(id))
            .map(|f| f.id.clone())
            .collect();
        let label = format!("Deleted folder “{}”", clip(&folder.name, LABEL_NAME_MAX));
        self.delete_folder(id);
        for f in self.p.files.iter_mut().filter(|f| files.contains(&f.id)) {
            f.folder_id = None;
        }
        self.push_undo(
            label,
            Undo::Folder {
                folder,
                members,
                files,
            },
        );
    }

    pub(super) fn remove_file_undoable(&mut self, id: &str) {
        let Some(index) = self.p.files.iter().position(|f| f.id == id) else {
            return;
        };
        let file = self.p.files.remove(index);
        let name = std::path::Path::new(&file.path)
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.save();
        self.push_undo(
            format!("Removed “{}” from the sidebar", clip(&name, LABEL_NAME_MAX)),
            Undo::File { file, index },
        );
    }

    /// Deletes a space and keeps everything it held, so the undo can put it back.
    pub(super) fn delete_space_undoable(&mut self, id: &str) -> Result<()> {
        if self.p.spaces.len() <= 1 {
            return Ok(());
        }
        let Some(index) = self.p.spaces.iter().position(|s| s.id == id) else {
            return Ok(());
        };
        let space = self.p.spaces[index].clone();
        let (tabs, folders, files) = self.space_contents(id);
        let rules_before = self.p.link_rules.clone();
        let fallback = self.p.link_fallback.clone();
        let was_current = self.p.current_space == id;
        self.delete_space(id)?;
        self.p.files.retain(|f| f.space_id != id);
        let rules: Vec<LinkRule> = rules_before
            .into_iter()
            .filter(|r| !self.p.link_rules.contains(r))
            .collect();
        let fallback = if self.p.link_fallback.is_none() {
            fallback
        } else {
            None
        };
        let label = format!("Deleted space “{}”", clip(&space.name, LABEL_NAME_MAX));
        self.push_undo(
            label,
            Undo::Space {
                space,
                index,
                tabs,
                folders,
                rules,
                fallback,
                files,
                was_current,
            },
        );
        Ok(())
    }

    /// The tabs, folders and sidebar files of a space, with their positions, as the undo needs them.
    fn space_contents(
        &self,
        id: &str,
    ) -> (Vec<ClosedTab>, Vec<TabFolder>, Vec<(usize, SidebarFile)>) {
        let tabs = self
            .tabs
            .iter()
            .enumerate()
            .filter(|(_, t)| t.space_id.as_deref() == Some(id))
            .map(|(i, t)| ClosedTab {
                index: i,
                tab: t.snapshot(),
                was_visible: false,
            })
            .collect();
        let folders = self
            .p
            .folders
            .iter()
            .filter(|f| f.space_id == id)
            .cloned()
            .collect();
        let files = self
            .p
            .files
            .iter()
            .enumerate()
            .filter(|(_, f)| f.space_id == id)
            .map(|(i, f)| (i, f.clone()))
            .collect();
        (tabs, folders, files)
    }
}
