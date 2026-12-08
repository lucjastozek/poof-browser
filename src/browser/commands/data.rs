//! Commands from the sidebar UI: downloads, files, passwords, history, backups, imports and extensions.

use super::*;

/// How many extensions the toolbar can hold.
const PINNED_EXTS_MAX: usize = 8;

impl Browser {
    /// Runs the commands of this group; any other command is handed back.
    pub(super) fn run_data(&mut self, cmd: Cmd) -> Result<Option<Cmd>> {
        match cmd {
            Cmd::PasswordOfferAccept => self.accept_password_offer(),
            Cmd::PasswordOfferDismiss { never } => self.dismiss_password_offer(never),
            Cmd::ListDownloads => self.list_downloads(),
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
            Cmd::ListPasswords => self.list_passwords(),
            Cmd::RevealPassword { id } => self.reveal_password(&id),
            Cmd::DeletePassword { id } => self.delete_password(&id),
            Cmd::SetSavePasswords { on } => {
                self.p.save_passwords = on;
                self.save();
            }
            Cmd::ImportArc { spaces, passwords } => self.start_arc_import(spaces, passwords),
            Cmd::ImportChrome => self.start_chrome_import(),
            Cmd::ListHistory { query } => self.list_history(&query),
            Cmd::DeleteHistory { id } => self.delete_history_entry(&id),
            Cmd::ClearHistory => self.clear_history(),
            Cmd::ClearSiteData { id } => self.clear_site_data_and_reload(id.as_deref()),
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
                    self.p.pinned_exts.retain(|d| d != &dir);
                    self.p.disabled_exts.retain(|d| d != &dir);
                    self.save();
                    self.toast("Removed. Restart the browser to finish unloading it.");
                    self.push_exts();
                }
                Err(e) => self.toast(&format!("Couldn’t remove: {e}")),
            },
            Cmd::ExtPopup { url, right } => self.open_ext_popup(&url, right),
            Cmd::ExtPopupClose => self.close_ext_popup(),
            Cmd::ToolsPopover {
                items,
                right,
                bottom,
            } => self.open_tools_popover(items, right, bottom),
            Cmd::ToolsPopoverClose => self.close_tools_popover(),
            Cmd::PinExt { dir, on } => {
                self.p.pinned_exts.retain(|d| d != &dir);
                if on && self.p.pinned_exts.len() < PINNED_EXTS_MAX {
                    self.p.pinned_exts.push(dir);
                }
                self.save();
                self.push_exts();
            }
            Cmd::SetExtEnabled { dir, on } => {
                self.p.disabled_exts.retain(|d| d != &dir);
                if !on {
                    self.p.disabled_exts.push(dir);
                }
                self.save();
                self.toast(if on {
                    "Turns on after a restart."
                } else {
                    "Turns off after a restart."
                });
                self.push_exts();
            }
            other => return Ok(Some(other)),
        }
        Ok(None)
    }
}
