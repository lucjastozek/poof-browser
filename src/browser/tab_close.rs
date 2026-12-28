//! Closing, unloading and reopening tabs.

use super::*;

/// Closed tabs kept for reopening, most recent first.
const CLOSED_TABS_MAX: usize = 25;

impl Browser {
    pub(super) fn close_tab(&mut self, id: &str) -> Result<()> {
        let Some(idx) = self.tabs.iter().position(|t| t.id == id) else {
            return Ok(());
        };
        if self.split_has(id) {
            self.end_split();
            self.relayout();
        }
        self.saved_splits.retain(|s| s.a != id && s.b != id);
        let was_visible = self.visible.as_deref() == Some(id);
        if was_visible {
            self.leave_fullscreen();
            self.visible = None;
            if let Some(wv) = &self.tabs[idx].webview {
                let _ = wv.set_visible(false);
            }
            if let Some(devtools) = self.devtools.as_ref() {
                let _ = devtools.set_visible(false);
            }
        }
        self.bg_tabs.remove(id);
        self.mru.retain(|x| x != id);
        if self.tabs[idx].kind == Kind::Normal {
            self.remove_normal_tab(id, idx, was_visible);
        } else {
            self.reset_pinned_tab(id, idx, was_visible);
        }
        self.active.retain(|_, v| v != id);
        if was_visible {
            self.restore_space_tab()?;
        }
        self.prune_ext_done();
        self.save();
        Ok(())
    }

    /// Takes a normal tab out of the list. Its address goes to the closed tabs, for reopening.
    fn remove_normal_tab(&mut self, id: &str, idx: usize, was_visible: bool) {
        self.logged_urls.remove(id);
        self.closed_tabs.insert(0, self.tabs[idx].url.clone());
        self.closed_tabs.truncate(CLOSED_TABS_MAX);
        let mut removed = self.tabs.remove(idx);
        let webview = removed.webview.take();
        self.retire_webview(&removed.id, &removed.profile_id, webview);
        // A blank new tab is not worth an undo toast.
        if removed.url != "about:blank" {
            if let Some(rec) = self.undo_rec.as_mut() {
                rec.closed_tab(idx, removed, was_visible);
            }
        }
    }

    /// A pinned or favorite tab is only unloaded and reset to its home address; its entry stays.
    fn reset_pinned_tab(&mut self, id: &str, idx: usize, was_visible: bool) {
        let t = &mut self.tabs[idx];
        if t.url != t.home {
            if let Some(rec) = self.undo_rec.as_mut() {
                rec.reset(id, &t.url, was_visible);
            }
        }
        let webview = t.webview.take();
        t.url = t.home.clone();
        let profile_id = t.profile_id.clone();
        self.retire_webview(id, &profile_id, webview);
    }

    /// Frees the tab's WebView but keeps the entry (and its current URL) in the sidebar.
    pub(super) fn unload_tab(&mut self, id: &str) -> Result<()> {
        let Some(idx) = self.tabs.iter().position(|t| t.id == id) else {
            return Ok(());
        };
        if self.tabs[idx].webview.is_none() {
            return Ok(());
        }
        if self.split_has(id) {
            self.close_split();
        }
        if self.visible.as_deref() == Some(id) {
            // Move to a neighbouring tab first, so the unloaded one is not reloaded right away.
            let ids = self.space_tab_ids();
            let pos = ids.iter().position(|x| x == id).unwrap_or(0);
            let next = ids
                .get(pos + 1)
                .or_else(|| pos.checked_sub(1).and_then(|p| ids.get(p)))
                .cloned();
            match next {
                Some(n) => self.activate(&n)?,
                None => {
                    if self.devtools_open {
                        self.close_devtools();
                    }
                    self.hide_visible();
                }
            }
        }
        self.active.retain(|_, v| v != id);
        if let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) {
            let webview = t.webview.take();
            t.last_active = SystemTime::now();
            let profile_id = t.profile_id.clone();
            self.retire_webview(id, &profile_id, webview);
        }
        self.prune_ext_done();
        self.save();
        Ok(())
    }

    /// Closes every unpinned tab of the current space that is not inside a folder.
    pub(super) fn clear_tabs(&mut self) -> Result<()> {
        let space = self.p.current_space.clone();
        let ids: Vec<String> = self
            .tabs
            .iter()
            .filter(|t| {
                t.kind == Kind::Normal
                    && t.folder_id.is_none()
                    && t.space_id.as_deref() == Some(space.as_str())
            })
            .map(|t| t.id.clone())
            .collect();
        // Visible tab last, so focus is only restored once.
        let visible = self.visible.clone();
        for id in ids
            .iter()
            .filter(|id| visible.as_deref() != Some(id.as_str()))
        {
            self.close_tab(id)?;
        }
        if let Some(v) = visible.filter(|v| ids.contains(v)) {
            self.close_tab(&v)?;
        }
        Ok(())
    }

    pub(super) fn reopen_closed_tab(&mut self) -> Result<()> {
        if self.closed_tabs.is_empty() {
            return Ok(());
        }
        let url = self.closed_tabs.remove(0);
        self.new_tab(&url)
    }
}
