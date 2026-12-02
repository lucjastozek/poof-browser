//! Taking things back: `undo_last` and the keys that reach it.
//!
//! What can be undone is recorded in `undo.rs`.

use super::*;

impl Browser {
    /// Puts a tab back and, when it was showing, shows it again.
    fn reinsert(&mut self, closed: ClosedTab) -> Option<String> {
        let ClosedTab {
            index,
            mut tab,
            was_visible,
        } = closed;
        if self.tabs.iter().any(|t| t.id == tab.id) {
            return None;
        }
        if let Some(space) = &tab.space_id {
            if !self.p.spaces.iter().any(|s| &s.id == space) {
                return None;
            }
        }
        if let Some(folder) = &tab.folder_id {
            if !self.p.folders.iter().any(|f| &f.id == folder) {
                tab.folder_id = None;
            }
        }
        if let Some(p) = self.closed_tabs.iter().position(|u| *u == tab.url) {
            self.closed_tabs.remove(p);
        }
        let id = tab.id.clone();
        let at = index.min(self.tabs.len());
        self.tabs.insert(at, tab);
        was_visible.then_some(id)
    }

    /// Shows a restored tab, switching to its space first when needed.
    fn show_restored(&mut self, id: &str) -> Result<()> {
        let space = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.space_id.clone());
        if let Some(space) = space {
            if space != self.p.current_space {
                self.switch_space(&space)?;
            }
        }
        self.activate(id)
    }

    /// Ctrl+Shift+T: puts the last closed tab back exactly where it was; when the last thing
    /// undoable was something else, it reopens the most recent closed address as before.
    pub(in crate::browser) fn reopen_or_undo(&mut self) -> Result<()> {
        let tab_close_last = matches!(
            self.undo_stack.last(),
            Some((_, Undo::Tabs { closed, .. })) if !closed.is_empty()
        );
        if tab_close_last {
            self.undo_last()
        } else {
            self.reopen_closed_tab()
        }
    }

    /// Ctrl+Z reached the page: `undo` runs at once, `undo_soft` first checks that the page is
    /// not in a text field (whose own undo must win).
    pub(in crate::browser) fn on_undo_key(&mut self, k: &str) {
        if k == "undo" {
            if let Err(e) = self.undo_last() {
                log::error!("{e:#}");
            }
            return;
        }
        if self.undo_stack.is_empty() {
            return;
        }
        let Some(wv) = self.visible_webview() else {
            return;
        };
        let proxy = self.proxy.clone();
        let _ = wv.evaluate_script_with_callback(EDITING_JS, move |editing| {
            if editing.trim() == "false" {
                let _ = proxy.send_event(UserEvent::Shortcut {
                    tab: String::new(),
                    command: "undo".to_string(),
                });
            }
        });
    }

    pub(in crate::browser) fn undo_last(&mut self) -> Result<()> {
        let Some((_, undo)) = self.undo_stack.pop() else {
            self.toast("Nothing to undo");
            return Ok(());
        };
        let mut show: Option<String> = None;
        let mut said = "Restored";
        match undo {
            Undo::Tabs { closed, resets } => {
                for (id, url, was_visible) in resets {
                    if let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) {
                        t.url = url;
                        if was_visible {
                            show = Some(id);
                        }
                    }
                }
                // Reverse of removal order, so every tab lands on the index it left.
                for c in closed.into_iter().rev() {
                    if let Some(id) = self.reinsert(c) {
                        show = Some(id);
                    }
                }
            }
            Undo::Folder {
                folder,
                members,
                files,
            } => {
                let space_ok = self.p.spaces.iter().any(|s| s.id == folder.space_id);
                if space_ok && !self.p.folders.iter().any(|f| f.id == folder.id) {
                    let fid = folder.id.clone();
                    self.p.folders.push(folder);
                    for t in self
                        .tabs
                        .iter_mut()
                        .filter(|t| members.contains(&t.id) && t.folder_id.is_none())
                    {
                        t.folder_id = Some(fid.clone());
                    }
                    for f in self
                        .p
                        .files
                        .iter_mut()
                        .filter(|f| files.contains(&f.id) && f.folder_id.is_none())
                    {
                        f.folder_id = Some(fid.clone());
                    }
                }
            }
            Undo::File { mut file, index } => {
                let space_ok = self.p.spaces.iter().any(|s| s.id == file.space_id);
                if space_ok && !self.p.files.iter().any(|f| f.id == file.id) {
                    if let Some(folder) = &file.folder_id {
                        if !self.p.folders.iter().any(|f| &f.id == folder) {
                            file.folder_id = None;
                        }
                    }
                    let at = index.min(self.p.files.len());
                    self.p.files.insert(at, file);
                }
            }
            Undo::Kind {
                id,
                kind,
                space_id,
                home,
            } => {
                if let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) {
                    t.kind = kind;
                    t.space_id = space_id;
                    t.home = home;
                }
            }
            Undo::Space {
                space,
                index,
                tabs,
                folders,
                rules,
                fallback,
                files,
                was_current,
            } => {
                let profile_ok = self.p.profiles.iter().any(|p| p.id == space.profile_id);
                if !profile_ok || self.p.spaces.iter().any(|s| s.id == space.id) {
                    self.toast("Couldn't restore the space");
                    return Ok(());
                }
                let id = space.id.clone();
                let at = index.min(self.p.spaces.len());
                self.p.spaces.insert(at, space);
                self.p.folders.extend(folders);
                for c in tabs {
                    self.reinsert(c);
                }
                for (at, f) in files {
                    let at = at.min(self.p.files.len());
                    self.p.files.insert(at, f);
                }
                for rule in rules {
                    if !self.p.link_rules.contains(&rule) {
                        self.p.link_rules.push(rule);
                    }
                }
                if self.p.link_fallback.is_none() {
                    self.p.link_fallback = fallback;
                }
                if was_current {
                    self.switch_space(&id)?;
                }
                said = "Space restored";
            }
        }
        if let Some(id) = show {
            self.show_restored(&id)?;
        }
        self.save();
        self.toast(said);
        if !self.undo_stack.is_empty() {
            open_undo_window();
        }
        Ok(())
    }
}
