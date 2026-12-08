//! Commands from the sidebar UI: tabs, split view, spaces and folders.

use super::*;

impl Browser {
    /// Runs the commands of this group; any other command is handed back.
    pub(super) fn run_tabs(&mut self, cmd: Cmd) -> Result<Option<Cmd>> {
        match cmd {
            Cmd::SetSchedules { rules } => self.set_schedules(rules),
            Cmd::ResumeSpace { id } => self.resume_space(&id)?,
            Cmd::SplitTab {
                id,
                target,
                stacked,
                first,
            } => self.open_split(&id, target.as_deref(), stacked, first)?,
            Cmd::TabDrag { active } => {
                if self.tab_drag != active {
                    self.tab_drag = active;
                    self.relayout();
                }
            }
            Cmd::SplitClose { id } => match id {
                Some(id) if !self.split_has(&id) => {
                    self.saved_splits.retain(|s| s.a != id && s.b != id)
                }
                _ => self.close_split(),
            },
            Cmd::SplitOrientation => self.toggle_split_orientation(),
            Cmd::SplitRatio { ratio } => {
                if ratio.is_finite() {
                    if let Some(sp) = self.split.as_mut() {
                        sp.ratio = ratio.clamp(0.15, 0.85);
                    }
                    self.relayout();
                }
            }
            Cmd::NewTab { input } => self.new_tab(&normalize(&input, &self.p.search_engine))?,
            Cmd::Navigate { input } => {
                let url = normalize(&input, &self.p.search_engine);
                if let Some(wv) = self.visible_webview() {
                    wv.load_url(&url)?;
                } else {
                    self.new_tab(&url)?;
                }
                // Feedforward: the tab shows that it is loading now, before WebView2 reports the start.
                if let Some(id) = self.visible.clone() {
                    self.set_tab_loading(&id, true);
                }
            }
            Cmd::StopLoading => self.stop_loading(),
            Cmd::SelectTab { id } => self.activate(&id)?,
            Cmd::CloseTab { id } => self.close_tab_undoable(&id)?,
            Cmd::UnloadTab { id } => self.unload_tab(&id)?,
            Cmd::RenameTab { id, name } => self.rename_tab(&id, &name),
            Cmd::SetKeepAwake { id, on } => self.set_keep_awake(&id, on),
            Cmd::ClearTabs => self.clear_tabs_undoable()?,
            Cmd::Undo => self.undo_last()?,
            Cmd::ResetHints => self.reset_hints(),
            Cmd::PinTab { id } => self.set_kind(&id, Kind::Pinned),
            Cmd::UnpinTab { id } | Cmd::UnfavTab { id } => self.unset_kind_undoable(&id),
            Cmd::FavTab { id } => self.set_kind(&id, Kind::Favorite),
            Cmd::SwitchSpace { id, keep_focus } => {
                self.switch_space_with(&id, keep_focus)?;
                if keep_focus {
                    let _ = self.sidebar.focus();
                }
            }
            Cmd::SpaceSnapshots => self.push_space_snapshots(),
            Cmd::FocusTab { id } => self.focus_tab(&id),
            Cmd::CycleSpace { dir } => self.cycle_space(dir)?,
            Cmd::AddSpace(space) => self.add_space(space)?,
            Cmd::EditSpace {
                id,
                name,
                icon,
                color,
            } => self.edit_space(&id, &name, &icon, color),
            Cmd::DeleteSpace { id } => self.delete_space_undoable(&id)?,
            Cmd::MoveTab { id, to, index } => self.move_tab(&id, &to, index),
            Cmd::CreateFolder { name } => self.create_folder(&name),
            Cmd::CreateLiveFolder {
                name,
                source,
                interval_minutes,
            } => self.create_live_folder(&name, source, interval_minutes),
            Cmd::EditLiveFolder {
                id,
                name,
                source,
                interval_minutes,
            } => self.edit_live_folder(&id, &name, source, interval_minutes),
            Cmd::RefreshLiveFolder { id } => self.refresh_live_folder(&id),
            Cmd::RenameFolder { id, name } => self.rename_folder(&id, &name),
            Cmd::DeleteFolder { id } => self.delete_folder_undoable(&id),
            Cmd::ToggleFolderCollapsed { id } => self.toggle_folder_collapsed(&id),
            Cmd::MoveFolder { id, to, index } => self.move_folder(&id, &to, index),
            Cmd::MoveTabToFolder {
                id,
                folder_id,
                index,
            } => self.move_tab_to_folder(&id, folder_id, index),
            Cmd::SwitcherPoll => {
                // Ctrl may be released before the sidebar has keyboard focus, so poll for it.
                if self.switcher.is_some() && !ctrl_held() {
                    self.switcher_close(true)?;
                }
            }
            Cmd::SwitcherCommit => self.switcher_close(true)?,
            Cmd::SwitcherCancel => self.switcher_close(false)?,
            Cmd::SwitcherPick { id } => {
                if let Some(sw) = self.switcher.as_mut() {
                    if let Some(i) = sw.ids.iter().position(|x| *x == id) {
                        sw.index = i;
                    }
                }
                self.switcher_close(true)?;
            }
            other => return Ok(Some(other)),
        }
        Ok(None)
    }
}
