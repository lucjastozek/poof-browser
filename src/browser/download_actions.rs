//! File actions on the download list: pause, resume, cancel, open, reveal, drag out, remove.

use super::*;

/// What follows the pointer while a download is dragged out (a generic document card).
#[cfg(any(windows, target_os = "macos"))]
pub(super) const DRAG_PREVIEW: &[u8] = include_bytes!("drag-file.png");

impl Browser {
    pub(super) fn pause_download(&mut self, id: &str) {
        self.control_live_download(id, DownloadControl::Pause);
    }

    pub(super) fn resume_download(&mut self, id: &str) {
        self.control_live_download(id, DownloadControl::Resume);
    }

    /// Cancels a running download. If nothing is running behind the entry any more, it is just
    /// marked as cancelled.
    pub(super) fn cancel_download(&mut self, id: &str) {
        if self.control_live_download(id, DownloadControl::Cancel) {
            return;
        }
        // No operation behind it (it is already gone): just settle the entry.
        if let Some(entry) = self
            .downloads
            .iter_mut()
            .find(|d| d.id == id && d.status.is_live())
        {
            entry.status = DownloadStatus::Cancelled;
            self.release_lingering();
            self.persist_downloads();
            self.push_downloads();
        }
    }

    /// Asks WebView2 to act on a live download; the state change comes back as an event.
    fn control_live_download(&mut self, id: &str, action: DownloadControl) -> bool {
        let live = self
            .downloads
            .iter()
            .any(|d| d.id == id && d.status.is_live());
        if !live {
            return false;
        }
        let done = control_download(id, action);
        if !done {
            self.toast("That download can’t be changed right now.");
        }
        done
    }

    pub(super) fn open_download(&mut self, id: &str) {
        let Some(path) = self.finished_download_path(id) else {
            return;
        };
        if path.exists() {
            open_with_default_app(&path);
        } else {
            self.mark_download_missing(id);
        }
    }

    /// Drags a finished download out of the window: dropped on a page it is uploaded, dropped in
    /// another app or a folder it is copied. The sidebar sends this once the pointer has moved
    /// far enough with the button held; the drag then runs until the button is released.
    pub(super) fn drag_download(&mut self, id: &str) {
        let Some(path) = self.finished_download_path(id) else {
            return;
        };
        if !path.is_file() {
            self.mark_download_missing(id);
            return;
        }
        #[cfg(any(windows, target_os = "macos"))]
        {
            let result = drag::start_drag(
                &self.window,
                drag::DragItem::Files(vec![path]),
                drag::Image::Raw(DRAG_PREVIEW.to_vec()),
                |_, _| {},
                drag::Options::default(),
            );
            if let Err(e) = result {
                log::warn!("download drag failed: {e}");
            }
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        log::info!("dragging downloads out is not supported on this platform: {path:?}");
    }

    /// Reveals a finished download in the file manager.
    pub(super) fn show_download(&mut self, id: &str) {
        let Some(path) = self
            .downloads
            .iter()
            .find(|d| d.id == id)
            .map(|d| PathBuf::from(&d.path))
        else {
            return;
        };
        if path.exists() {
            reveal_in_file_manager(&path);
        } else if let Some(folder) = path.parent().filter(|f| f.is_dir()) {
            open_with_default_app(folder);
        } else {
            self.mark_download_missing(id);
        }
    }

    fn finished_download_path(&self, id: &str) -> Option<PathBuf> {
        self.downloads
            .iter()
            .find(|d| d.id == id && d.status == DownloadStatus::Completed)
            .map(|d| PathBuf::from(&d.path))
    }

    fn mark_download_missing(&mut self, id: &str) {
        if let Some(entry) = self.downloads.iter_mut().find(|d| d.id == id) {
            entry.missing = true;
        }
        self.toast("That file was moved or deleted.");
        self.push_downloads();
    }

    /// Removes a download from the list (the file stays); a running one is cancelled first.
    pub(super) fn remove_download(&mut self, id: &str) {
        self.cancel_download(id);
        self.downloads.retain(|d| d.id != id || d.status.is_live());
        self.persist_downloads();
        self.push_downloads();
    }

    /// Empties the list of everything that has finished.
    pub(super) fn clear_downloads(&mut self) {
        self.downloads.retain(|d| d.status.is_live());
        self.persist_downloads();
        self.push_downloads();
    }
}
