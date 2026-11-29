//! Commands from the sidebar UI. Short ones are handled inline; longer ones live next to the
//! state they change (spaces, folders, history, downloads, profile cleanup, DevTools).

use super::*;

impl Browser {
    /// Executes one command from the (trusted) sidebar UI.
    pub(super) fn run(&mut self, cmd: Cmd) -> Result<()> {
        match cmd {
            Cmd::Ready { local_min } => {
                // The sidebar just (re)loaded and has no state yet: force a full push.
                self.last_state_hash.set(0);
                self.tab_drag = false;
                self.sidebar_ready = true;
                // First load of this run: a schedule rule beats the remembered space.
                let first = !std::mem::replace(&mut self.launched, true);
                let scheduled = if first {
                    self.apply_schedule(local_min)
                } else {
                    None
                };
                self.restore_space_tab()?;
                if let Some(name) = scheduled {
                    self.toast_change(
                        &format!("Opened {name} because of your schedule"),
                        "general",
                    );
                } else if first {
                    self.offer_resume();
                }
                self.push_downloads();
                self.push_update_offer();
                self.open_startup_urls();
                self.refresh_due_live_folders();
            }
            Cmd::SetSchedules { rules } => self.set_schedules(rules),
            Cmd::ResumeSpace { id } => self.resume_space(&id)?,
            Cmd::SidebarCollapsed { collapsed } => {
                self.p.sidebar_collapsed = collapsed;
                self.peek = false;
                self.save();
                self.relayout();
            }
            Cmd::SidebarCompact { compact } => {
                self.p.sidebar_compact = compact;
                if compact {
                    self.p.sidebar_collapsed = false;
                }
                self.save();
                self.relayout();
            }
            Cmd::SidebarWidth { width, persist } => {
                if width.is_finite() {
                    self.p.sidebar_width = width.clamp(SIDEBAR_MIN_W, SIDEBAR_MAX_W);
                    if persist {
                        self.save();
                    }
                    self.relayout();
                }
            }
            Cmd::SidebarPeek { open } => {
                let want = open && self.p.sidebar_collapsed && !self.fullscreen;
                if want != self.peek {
                    self.peek = want;
                    self.relayout();
                }
            }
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
            Cmd::DeviceToggle => self.toggle_device_mode(),
            Cmd::DeviceSize { w, h, persist } => self.set_device_size(w, h, persist),
            Cmd::DeviceLayout { kind } => self.dev_layout(&kind),
            Cmd::CaptureSave { png, copied } => self.on_capture_save(&png, copied),
            Cmd::SplitRatio { ratio } => {
                if ratio.is_finite() {
                    if let Some(sp) = self.split.as_mut() {
                        sp.ratio = ratio.clamp(0.15, 0.85);
                    }
                    self.relayout();
                }
            }
            Cmd::ToggleScrollbar => self.toggle_scrollbar(),
            Cmd::FullscreenToggle => self.toggle_page_fullscreen(),
            Cmd::FullscreenLeave => self.leave_fullscreen(),
            Cmd::PasswordOfferAccept => self.accept_password_offer(),
            Cmd::PasswordOfferDismiss { never } => self.dismiss_password_offer(never),
            Cmd::ListDownloads => self.list_downloads(),
            Cmd::Capture => self.start_capture("area"),
            Cmd::PauseDownload { id } => self.pause_download(&id),
            Cmd::ResumeDownload { id } => self.resume_download(&id),
            Cmd::CancelDownload { id } => self.cancel_download(&id),
            Cmd::DragDownload { id } => self.drag_download(&id),
            Cmd::ExportBackup { categories } => self.export_backup(&categories),
            Cmd::PreviewBackup { data } => self.preview_backup(&data),
            Cmd::ApplyBackup(choices) => self.apply_backup(choices),
            Cmd::OpenFile { id, with_app } => self.open_file(&id, with_app),
            Cmd::RemoveFile { id } => self.remove_file_undoable(&id),
            Cmd::RevealFile { id } => self.reveal_file(&id),
            Cmd::MoveFile { id, folder_id } => self.move_file(&id, folder_id),
            Cmd::DragFiles { ids, folder_id } => self.drag_files(&ids, folder_id.as_deref()),
            Cmd::DropTarget { kind, id } => self.drop_target(&kind, id),
            Cmd::OpenDownload { id } => self.open_download(&id),
            Cmd::ShowDownload { id } => self.show_download(&id),
            Cmd::RemoveDownload { id } => self.remove_download(&id),
            Cmd::ClearDownloads => self.clear_downloads(),
            Cmd::DefaultBrowserStatus => self.push_default_browser_status(),
            Cmd::SetDefaultBrowser => self.set_default_browser(),
            Cmd::UpdateStatus => self.push_update_status(),
            Cmd::CheckUpdates => self.check_for_updates(),
            Cmd::ListPasswords => self.list_passwords(),
            Cmd::RevealPassword { id } => self.reveal_password(&id),
            Cmd::DeletePassword { id } => self.delete_password(&id),
            Cmd::SetSavePasswords { on } => {
                self.p.save_passwords = on;
                self.save();
            }
            Cmd::ImportArc { spaces, passwords } => self.start_arc_import(spaces, passwords),
            Cmd::ImportChrome => self.start_chrome_import(),
            Cmd::WindowMinimize => self.window.set_minimized(true),
            Cmd::WindowToggleMaximize => self.window.set_maximized(!self.window.is_maximized()),
            Cmd::WindowDrag => {
                log::debug!("window_drag received");
                if let Err(e) = self.window.drag_window() {
                    log::warn!("drag_window failed: {e}");
                }
            }
            Cmd::WindowClose => {
                let _ = self.proxy.send_event(UserEvent::CloseWindow);
            }
            Cmd::Overlay { open, snapshot } => {
                self.awaiting_backdrop = false;
                shortcuts::set_capturing(false);
                if open && snapshot && !self.overlay {
                    // The page stays until its picture is in the sidebar (`BackdropReady`).
                    self.awaiting_backdrop = self.start_page_snapshot();
                }
                if !self.awaiting_backdrop {
                    self.apply_overlay(open);
                }
            }
            Cmd::DownloadsPanel { open, x, y, w, h } => {
                let valid = [x, y, w, h].iter().all(|v| v.is_finite()) && w > 0.0 && h > 0.0;
                // The sidebar reports CSS pixels; native layout works in zoomed window pixels.
                let z = self.ui_zoom();
                let hole = (open && valid).then_some([x * z, y * z, w * z, h * z]);
                if hole != self.downloads_hole {
                    self.downloads_hole = hole;
                    self.relayout();
                }
            }
            Cmd::BackdropReady => {
                if std::mem::take(&mut self.awaiting_backdrop) {
                    self.apply_overlay(true);
                }
            }
            Cmd::SetShortcut { id, chord } => self.set_shortcut(&id, Some(&chord)),
            Cmd::ResetShortcut { id } => self.set_shortcut(&id, None),
            Cmd::ResetShortcuts => {
                self.p.shortcuts.clear();
                self.shortcuts_changed();
            }
            Cmd::ShortcutCapture { active } => shortcuts::set_capturing(active),
            Cmd::NewTab { input } => self.new_tab(&normalize(&input, &self.p.search_engine))?,
            Cmd::Navigate { input } => {
                let url = normalize(&input, &self.p.search_engine);
                if let Some(wv) = self.visible_webview() {
                    wv.load_url(&url)?;
                } else {
                    self.new_tab(&url)?;
                }
            }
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
            Cmd::SaveLinkRule {
                id,
                matches,
                pattern,
                target,
            } => self.save_link_rule(id, matches, &pattern, target),
            Cmd::SaveBoost {
                domain,
                enabled,
                css,
                js,
                zap,
            } => self.save_boost(domain, enabled, css, js, zap),
            Cmd::DeleteBoost { domain } => self.delete_boost(&domain),
            Cmd::StartZap => self.start_zap(),
            Cmd::SetMiniWindow { on } => {
                self.p.mini_window = on;
                self.save();
            }
            Cmd::SetPeekLinks { on } => self.set_peek_links(on),
            Cmd::SetFeedback { sound } => {
                self.p.feedback_sound = sound;
                self.save();
            }
            Cmd::OpenMini => {
                if self.p.mini_window {
                    let _ = self
                        .proxy
                        .send_event(UserEvent::OpenMini { url: String::new() });
                }
            }
            Cmd::MediaToggle { id } => self.media_toggle(&id),
            Cmd::DeleteLinkRule { id } => self.delete_link_rule(&id),
            Cmd::MoveLinkRule { id, delta } => self.move_link_rule(&id, delta),
            Cmd::SetLinkFallback { target } => self.set_link_fallback(target),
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
            Cmd::UpdateAccept => self.answer_update(true),
            Cmd::UpdateLater => self.answer_update(false),
            Cmd::ListHistory { query } => self.list_history(&query),
            Cmd::DeleteHistory { id } => self.delete_history_entry(&id),
            Cmd::ClearHistory => self.clear_history(),
            Cmd::SetTheme { theme } => {
                if matches!(theme.as_str(), "system" | "light" | "dark") {
                    self.p.theme = theme;
                    self.apply_theme();
                    self.save();
                }
            }
            Cmd::SetUiScale { percent } => self.set_ui_scale(percent),
            Cmd::SetHighContrast { on } => {
                self.p.high_contrast = on;
                self.save();
            }
            Cmd::SetReadingPrefs { prefs } => {
                self.p.reading = prefs.sanitized();
                self.save();
            }
            Cmd::ClearSiteZoom { host } => self.clear_site_zoom(host.as_deref()),
            Cmd::ReadingToggle => self.toggle_reading_view(),
            Cmd::SetSiteOverride { host, value } => self.set_site_override(&host, value),
            Cmd::SetOverridePresets { presets } => self.set_override_presets(presets),
            Cmd::ClearSiteData { id } => self.clear_site_data_and_reload(id.as_deref()),
            Cmd::SetDevProject {
                folder,
                reload,
                editor,
            } => self.set_dev_project(folder, reload, editor),
            Cmd::DevOffer { accept } => self.answer_dev_offer(accept),
            Cmd::CreateDevSpace => self.create_dev_space(&[]),
            Cmd::SetDevSpace { id } => self.set_dev_space(id),
            Cmd::SetRestoreTabs { on } => {
                self.p.restore_tabs = on;
                self.save();
            }
            Cmd::SetSearchEngine { id } => {
                if search::is_engine(&id) {
                    self.p.search_engine = id;
                    self.save();
                }
            }
            Cmd::SetAutoPip { on } => {
                self.p.auto_pip = on;
                self.save();
            }
            Cmd::UpdateProfileCleanup(hours) => self.update_profile_cleanup(hours),
            Cmd::ListExt => self.push_exts(),
            Cmd::InstallExt { input } => match store::parse_id(&input) {
                Some(id) => {
                    self.toast("Installing extension…");
                    self.spawn_install(id);
                }
                None => self.toast("That doesn’t look like a Web Store link or extension ID."),
            },
            Cmd::RemoveExt { dir } => match store::remove(&self.root, &dir) {
                Ok(()) => {
                    self.toast("Removed. Restart the browser to finish unloading it.");
                    self.push_exts();
                }
                Err(e) => self.toast(&format!("Couldn’t remove: {e}")),
            },
            Cmd::Back => self.eval_visible("history.back()"),
            Cmd::Forward => self.eval_visible("history.forward()"),
            Cmd::Reload => self.eval_visible("location.reload()"),
            Cmd::DevToolsToggle => self.toggle_devtools()?,
            Cmd::DevToolsPosition { position } => {
                if matches!(position.as_str(), "right" | "left" | "bottom" | "top") {
                    self.p.devtools_position = position;
                    self.p.devtools_size = self.devtools_size();
                    self.save();
                    self.relayout();
                }
            }
            Cmd::DevToolsSize { size, persist } => {
                if size.is_finite() {
                    self.p.devtools_size = size.clamp(PANEL_MIN, self.devtools_limit());
                    if persist {
                        self.save();
                    }
                    self.relayout();
                }
            }
            Cmd::DevToolsIcons { icons } => self.set_devtools_icons(icons),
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
        }
        Ok(())
    }
}