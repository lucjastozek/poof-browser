//! Tab lifecycle: open, activate, hide, unload and close.

use super::*;

impl Browser {
    pub(super) fn tab_by_id(&self, id: &str) -> Option<&Tab> {
        self.tabs.iter().find(|t| t.id == id)
    }

    pub(super) fn tab_webview(&self, id: &str) -> Option<&WebView> {
        self.tab_by_id(id)?.webview.as_ref()
    }

    pub(super) fn visible_tab(&self) -> Option<&Tab> {
        self.tab_by_id(self.visible.as_deref()?)
    }

    pub(super) fn visible_webview(&self) -> Option<&WebView> {
        self.visible_tab()?.webview.as_ref()
    }

    /// Moves `id` to the front of the most-recently-used list.
    pub(super) fn touch_mru(&mut self, id: &str) {
        self.mru.retain(|x| x != id);
        self.mru.insert(0, id.to_string());
    }

    pub(super) fn eval_visible(&self, js: &str) {
        if let Some(wv) = self.visible_webview() {
            let _ = wv.evaluate_script(js);
        }
    }

    pub(super) fn set_kind(&mut self, id: &str, kind: Kind) {
        let cur = self.p.current_space.clone();
        if let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) {
            t.kind = kind;
            t.space_id = if kind == Kind::Favorite {
                None
            } else {
                Some(t.space_id.clone().unwrap_or(cur))
            };
            t.home = t.url.clone();
        }
        self.save();
    }

    /// Drops a tab into a list. `to` is "pinned", "tab" or "fav"; `index` is its position in that list.
    pub(super) fn move_tab(&mut self, id: &str, to: &str, index: usize) {
        let sp = self.cur_space().clone();
        let Some(from) = self.tabs.iter().position(|t| t.id == id) else {
            return;
        };
        let mut t = self.tabs.remove(from);
        let kind = match to {
            "pinned" => Kind::Pinned,
            "fav" => Kind::Favorite,
            _ => Kind::Normal,
        };
        t.folder_id = None;
        if t.kind != kind {
            t.home = t.url.clone();
        }
        t.kind = kind;
        t.space_id = if kind == Kind::Favorite {
            None
        } else {
            Some(sp.id.clone())
        };
        let profile = t.profile_id.clone();
        let peers: Vec<usize> = self
            .tabs
            .iter()
            .enumerate()
            .filter(|(_, x)| {
                x.kind == kind
                    && if kind == Kind::Favorite {
                        x.profile_id == profile
                    } else {
                        x.space_id.as_deref() == Some(sp.id.as_str())
                            && (kind != Kind::Pinned || x.folder_id.is_none())
                    }
            })
            .map(|(i, _)| i)
            .collect();
        let pos = match peers.get(index) {
            Some(&i) => i,
            None => peers.last().map(|i| i + 1).unwrap_or(self.tabs.len()),
        };
        self.tabs.insert(pos, t);
        self.save();
    }

    pub(super) fn new_tab(&mut self, url: &str) -> Result<()> {
        let sp = self.cur_space().clone();
        let tab = Tab::new_blank(sp.profile_id, Some(sp.id), None, url);
        let id = tab.id.clone();
        self.p.tabs_opened = self.p.tabs_opened.saturating_add(1);
        self.tabs.push(tab);
        self.activate(&id)
    }

    pub(super) fn hide_visible(&mut self) {
        self.close_peek();
        self.end_split();
        self.leave_fullscreen();
        let Some(id) = self.visible.take() else {
            return;
        };
        // Only wake the page for auto-PIP when the user actually started a video on it.
        let try_pip = self.p.auto_pip && self.vid_tabs.contains(&id);
        let mut trimmed = false;
        if let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) {
            // The idle clock (for sleeping the tab) starts when the user leaves it.
            t.last_active = SystemTime::now();
            if let Some(wv) = t.webview.as_ref() {
                if try_pip {
                    pip::on_leave(wv);
                }
                let _ = wv.set_visible(false);
                // A page that may be about to pop out a video keeps its memory budget until
                // the next maintenance pass (`trim_hidden_tabs`) knows whether PIP started.
                if !try_pip && !is_playing_audio(wv) {
                    set_memory_level(wv, true);
                    trimmed = true;
                }
            }
        }
        if trimmed {
            self.low_mem.insert(id);
        }
        if let Some(devtools) = self.devtools.as_ref() {
            let _ = devtools.set_visible(false);
        }
    }

    pub(super) fn activate(&mut self, id: &str) -> Result<()> {
        let Some(idx) = self.tabs.iter().position(|t| t.id == id) else {
            return Ok(());
        };
        self.tabs[idx].last_active = SystemTime::now();
        self.touch_mru(id);
        self.bg_tabs.remove(id);
        if self.split.is_some() {
            if self.split_has(id) {
                return self.focus_split_pane(id);
            }
            self.end_split();
        }

        if self.split.is_none() {
            let pair = self
                .saved_splits
                .iter()
                .find(|s| {
                    (s.a == id || s.b == id)
                        && self.tabs.iter().any(|t| t.id == s.a)
                        && self.tabs.iter().any(|t| t.id == s.b)
                })
                .cloned();
            if let Some(pair) = pair {
                return self.restore_split(pair, id);
            }
        }

        if self.visible.as_deref() == Some(id) && !self.overlay {
            return Ok(());
        }
        self.hide_visible();
        self.ensure_webview(idx)?;
        self.overlay = false;
        self.visible = Some(id.to_string());
        self.apply_site_device_size();
        self.active
            .insert(self.p.current_space.clone(), id.to_string());
        if self.low_mem.remove(id) {
            if let Some(wv) = &self.tabs[idx].webview {
                set_memory_level(wv, false);
            }
        }
        self.refresh_load_bar();
        self.relayout();
        self.sync_scrollbar();
        if let Some(wv) = &self.tabs[idx].webview {
            wv.focus()?;
            if self.p.auto_pip && self.vid_tabs.contains(id) {
                pip::on_enter(wv);
            }
        }
        if self.p.restore_tabs {
            self.save();
        }
        if self.devtools_open {
            self.attach_devtools()?;
        }
        Ok(())
    }

    /// Focuses the page of a visible tab (or split pane); no-op when it is not on screen.
    pub(super) fn focus_tab(&mut self, id: &str) {
        if self.visible.as_deref() == Some(id) || self.split_has(id) {
            if let Some(wv) = self.tab_webview(id) {
                let _ = wv.focus();
            }
        }
    }

    /// Opens a link in a new tab right behind the current one without switching to it.
    pub(super) fn open_background_tab(&mut self, url: &str) -> Result<()> {
        let sp = self.cur_space().clone();
        let opener = self
            .visible
            .as_deref()
            .and_then(|v| self.tabs.iter().position(|t| t.id == v))
            .filter(|&i| {
                self.tabs[i].kind == Kind::Normal
                    && self.tabs[i].space_id.as_deref() == Some(sp.id.as_str())
            });
        let folder_id = opener.and_then(|i| self.tabs[i].folder_id.clone());
        let tab = Tab::new_blank(sp.profile_id, Some(sp.id), folder_id, url);
        let id = tab.id.clone();
        let pos = match opener {
            Some(i) => {
                // Several ctrl+clicks in a row keep their click order.
                let mut at = i + 1;
                while at < self.tabs.len() && self.bg_tabs.contains(&self.tabs[at].id) {
                    at += 1;
                }
                at
            }
            None => self.tabs.len(),
        };
        self.p.tabs_opened = self.p.tabs_opened.saturating_add(1);
        self.tabs.insert(pos, tab);
        self.bg_tabs.insert(id.clone());
        // Loads hidden so the page is ready when the user gets to it.
        if let Some(idx) = self.tabs.iter().position(|t| t.id == id) {
            if let Err(e) = self.ensure_webview(idx) {
                log::warn!("could not start background tab: {e:#}");
            }
        }
        if self.p.restore_tabs {
            self.save();
        }
        Ok(())
    }

    pub(super) fn activate_tab_index(&mut self, index: usize) -> Result<()> {
        let ids = self.space_tab_ids();
        if ids.is_empty() {
            return Ok(());
        }
        self.activate(&ids[index.min(ids.len() - 1)])
    }
}
