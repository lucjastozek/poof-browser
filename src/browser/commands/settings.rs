//! Commands from the sidebar UI: settings, shortcuts, link rules, boosts, updates and developer tools.

use super::*;

impl Browser {
    /// Runs the commands of this group; any other command is handed back.
    pub(super) fn run_settings(&mut self, cmd: Cmd) -> Result<Option<Cmd>> {
        match cmd {
            Cmd::DeviceToggle => self.toggle_device_mode(),
            Cmd::DeviceSize { w, h, persist } => self.set_device_size(w, h, persist),
            Cmd::DeviceLayout { kind } => self.dev_layout(&kind),
            Cmd::DefaultBrowserStatus => self.check_default_browser(),
            Cmd::SetDefaultBrowser => self.set_default_browser(),
            Cmd::WelcomeDone => {
                self.p.welcome_done = true;
                self.save();
            }
            Cmd::UpdateStatus => self.push_update_status(),
            Cmd::CheckUpdates => self.check_for_updates(),
            Cmd::SetShortcut { id, chord } => self.set_shortcut(&id, Some(&chord)),
            Cmd::ResetShortcut { id } => self.set_shortcut(&id, None),
            Cmd::ResetShortcuts => {
                self.p.shortcuts.clear();
                self.shortcuts_changed();
            }
            Cmd::ShortcutCapture { active } => shortcuts::set_capturing(active),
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
            Cmd::DeleteLinkRule { id } => self.delete_link_rule(&id),
            Cmd::MoveLinkRule { id, delta } => self.move_link_rule(&id, delta),
            Cmd::SetLinkFallback { target } => self.set_link_fallback(target),
            Cmd::UpdateAccept => self.answer_update(true),
            Cmd::UpdateLater => self.answer_update(false),
            Cmd::UpdateRestart => self.restart_for_update(),
            Cmd::SetSiteOverride { host, value } => self.set_site_override(&host, value),
            Cmd::SetOverridePresets { presets } => self.set_override_presets(presets),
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
            other => return Ok(Some(other)),
        }
        Ok(None)
    }
}
