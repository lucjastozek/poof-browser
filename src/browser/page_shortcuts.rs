//! Keyboard shortcuts that reach native code from a page or the sidebar.

use super::*;

impl Browser {
    /// A shortcut native code saw pressed (`UserEvent::Shortcut`). Pages cannot send these: they
    /// could close tabs or open panels without a key press.
    pub(super) fn on_shortcut(&mut self, tab: &str, command: &str) {
        match command {
            "undo" | "undo_soft" => {
                if tab.is_empty() {
                    self.on_undo_key(command);
                }
            }
            "history" => self.toggle_history_view(tab),
            "downloads" => self.toggle_downloads_view(tab),
            _ => {
                self.run_shortcut(tab, command);
                self.push_state();
            }
        }
    }

    /// Runs a keyboard shortcut (`k` is the shortcut's name) for the tab it came from.
    pub(super) fn run_shortcut(&mut self, tab: &str, k: &str) {
        if k == "new_tab" {
            // Same as the sidebar's New tab button: the command palette over this page.
            let _ = self.sidebar.focus();
            let _ = self
                .sidebar
                .evaluate_script("window.__openNewTab && window.__openNewTab()");
            return;
        }
        // An empty tab ID means the shortcut originated in the sidebar.
        let active_tab = self.visible.clone().unwrap_or_default();
        let tab = if tab.is_empty() {
            active_tab.as_str()
        } else {
            tab
        };
        if self.split_has(tab) && self.visible.as_deref() != Some(tab) {
            let id = tab.to_string();
            let _ = self.focus_split_pane(&id);
        }
        if self.visible.as_deref() != Some(tab) {
            return;
        }
        if let Err(e) = self.run_tab_shortcut(tab, k) {
            log::error!("{e:#}");
        }
    }

    /// Shortcuts that act on the visible tab: navigation, tab and space switching, and the tab itself.
    fn run_tab_shortcut(&mut self, tab: &str, k: &str) -> Result<()> {
        match k {
            "focus_url" => {
                let _ = self.sidebar.focus();
                let _ = self
                    .sidebar
                    .evaluate_script("window.__focusUrl && window.__focusUrl()");
                Ok(())
            }
            "close" => self.close_tab_undoable(tab),
            "reopen" => self.reopen_or_undo(),
            "back" => {
                self.eval_visible("history.back()");
                Ok(())
            }
            "forward" => {
                self.eval_visible("history.forward()");
                Ok(())
            }
            "reload" => {
                self.eval_visible("location.reload()");
                Ok(())
            }
            "print" => {
                self.eval_visible("window.print()");
                Ok(())
            }
            "space_next" => self.cycle_space(1),
            "space_prev" => self.cycle_space(-1),
            "tab_next" => self.switcher_step(1),
            "tab_prev" => self.switcher_step(-1),
            "tab_1" | "tab_2" | "tab_3" | "tab_4" | "tab_5" | "tab_6" | "tab_7" | "tab_8"
            | "tab_last" => {
                let index = if k == "tab_last" {
                    usize::MAX
                } else {
                    k[4..].parse::<usize>().unwrap_or(1).saturating_sub(1)
                };
                self.activate_tab_index(index)
            }
            "copy_clean_link" => {
                self.copy_clean_link(tab);
                Ok(())
            }
            "favorite" => {
                self.set_kind(tab, Kind::Favorite);
                Ok(())
            }
            _ => self.run_tool_shortcut(k),
        }
    }

    /// Shortcuts for page tools: capture, reading view, DevTools, device mode, split and scrollbar.
    fn run_tool_shortcut(&mut self, k: &str) -> Result<()> {
        match k {
            "capture" => {
                self.start_capture("area");
                Ok(())
            }
            "reading_view" => {
                self.toggle_reading_view();
                Ok(())
            }
            "devtools_toggle" => self.toggle_devtools(),
            "device_mode" => {
                self.toggle_device_mode();
                Ok(())
            }
            "dev_layout_tools" => {
                self.dev_layout("tools");
                Ok(())
            }
            "dev_layout_widths" => {
                self.dev_layout("widths");
                Ok(())
            }
            "split_toggle" => self.toggle_split(),
            "split_orient" => {
                self.toggle_split_orientation();
                Ok(())
            }
            "toggle_scrollbar" => {
                self.toggle_scrollbar();
                Ok(())
            }
            _ => Ok(()),
        }
    }
}
