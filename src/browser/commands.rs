//! Commands from the sidebar UI that are not about tabs, data or settings: the sidebar's layout and
//! overlays, the window and the page chrome. The others are grouped by topic in `commands/`.

use super::*;

mod data;
mod settings;
mod tabs;

impl Browser {
    /// Executes one command from the (trusted) sidebar UI.
    pub(super) fn run(&mut self, cmd: Cmd) -> Result<()> {
        let Some(cmd) = self.run_tabs(cmd)? else {
            return Ok(());
        };
        let Some(cmd) = self.run_data(cmd)? else {
            return Ok(());
        };
        let Some(cmd) = self.run_settings(cmd)? else {
            return Ok(());
        };
        let Some(cmd) = self.run_sidebar(cmd)? else {
            return Ok(());
        };
        self.run_chrome(cmd)
    }

    /// The sidebar's layout and overlay commands. Returns the command when it is not one of them.
    fn run_sidebar(&mut self, cmd: Cmd) -> Result<Option<Cmd>> {
        match cmd {
            Cmd::Ready { local_min } => self.on_sidebar_ready(local_min)?,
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
            Cmd::Overlay { open, snapshot } => {
                self.awaiting_backdrop = false;
                shortcuts::set_capturing(false);
                if open && snapshot && !self.overlay {
                    // The page stays until the sidebar has been told about its picture, or that there is none
                    // (`__pageBackdrop`, then `BackdropReady`).
                    self.awaiting_backdrop = true;
                    if !self.overlay_snapshot() {
                        self.call_sidebar("__pageBackdrop", &Value::Null);
                    }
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
            other => return Ok(Some(other)),
        }
        Ok(None)
    }

    /// The sidebar has loaded: the first run applies the schedule or offers to resume.
    fn on_sidebar_ready(&mut self, local_min: Option<u16>) -> Result<()> {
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
        Ok(())
    }

    /// The window, page chrome and page navigation commands.
    fn run_chrome(&mut self, cmd: Cmd) -> Result<()> {
        match cmd {
            Cmd::CaptureSave { png, copied } => self.on_capture_save(&png, copied),
            Cmd::ToggleScrollbar => self.toggle_scrollbar(),
            Cmd::FullscreenToggle => self.toggle_page_fullscreen(),
            Cmd::FullscreenLeave => {
                self.close_reading_view();
                self.leave_fullscreen();
            }
            Cmd::Capture => self.start_capture("area"),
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
            Cmd::MediaToggle { id } => self.media_toggle(&id),
            Cmd::MediaClose { id } => self.media_close(&id),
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
            Cmd::Back => self.eval_visible("history.back()"),
            Cmd::Forward => self.eval_visible("history.forward()"),
            Cmd::Reload => self.eval_visible("location.reload()"),
            _ => debug_assert!(false, "a command belongs to no group in commands/"),
        }
        Ok(())
    }
}
