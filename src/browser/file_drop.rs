//! Dropping files on the sidebar pins them, and dragging pinned files out of the window.
//!
//! Completed downloads dropped on the tab lists open as tabs; other files dropped on lists are
//! pinned there. Dropping on a folder or space pins them there.

use super::*;

impl Browser {
    pub(super) fn on_file_drag(&self, pos: Option<(i32, i32)>) {
        let arg = match pos {
            Some((x, y)) => {
                let k = self.window.scale_factor() * self.ui_zoom();
                json!([f64::from(x) / k, f64::from(y) / k]).to_string()
            }
            None => "null".to_string(),
        };
        let _ = self
            .sidebar
            .evaluate_script(&format!("window.__fileOver&&window.__fileOver({arg})"));
    }

    /// Files landed on the sidebar: keep them until the sidebar says what was under the pointer.
    pub(super) fn on_file_drop(&mut self, paths: Vec<PathBuf>, pos: (i32, i32)) {
        self.on_file_drag(None);
        if paths.is_empty() {
            return;
        }
        self.pending_drop = paths;
        let k = self.window.scale_factor() * self.ui_zoom();
        let _ = self.sidebar.evaluate_script(&format!(
            "window.__fileDropped&&window.__fileDropped({},{})",
            f64::from(pos.0) / k,
            f64::from(pos.1) / k
        ));
    }

    /// The sidebar's answer to a drop. It is trusted UI, but the files themselves never pass
    /// through it: they were kept natively.
    pub(super) fn drop_target(&mut self, kind: &str, id: Option<String>) {
        let paths = std::mem::take(&mut self.pending_drop);
        if paths.is_empty() {
            return;
        }
        let target = drop_destination(kind, id, &self.p.current_space);
        let (open_paths, pin_paths) = match &target {
            Some(_) if matches!(kind, "pinned" | "tabs") => paths
                .into_iter()
                .partition(|path| is_completed_download(path, &self.downloads)),
            Some(_) => (Vec::new(), paths),
            None => (paths, Vec::new()),
        };
        for path in open_paths.iter().take(10) {
            if let Ok(address) = url::Url::from_file_path(path) {
                self.on_external_launch(Some(address.to_string()));
            }
        }
        let Some((space, folder)) = target else {
            return;
        };
        if pin_paths.is_empty() {
            return;
        }
        let n = self.add_files(&pin_paths, &space, folder);
        if n > 0 {
            let where_ = self
                .p
                .spaces
                .iter()
                .find(|s| s.id == space)
                .map(|s| clip(&s.name, 24))
                .unwrap_or_default();
            self.toast(&format!(
                "Pinned {n} {} to {where_}",
                if n == 1 { "file" } else { "files" }
            ));
        }
        self.push_state();
    }

    /// Native drag of sidebar files out of the window (the pointer is still down): dropped on a
    /// page they are uploaded, in a mail they are attached, in a folder they are copied.
    pub(super) fn drag_files(&mut self, ids: &[String], folder_id: Option<&str>) {
        let paths: Vec<PathBuf> = self
            .p
            .files
            .iter()
            .filter(|f| match folder_id {
                Some(folder) => {
                    f.folder_id.as_deref() == Some(folder) && f.space_id == self.p.current_space
                }
                None => ids.contains(&f.id),
            })
            .map(|f| PathBuf::from(&f.path))
            .filter(|p| p.exists())
            .collect();
        if paths.is_empty() {
            self.toast("There are no files to drag.");
            return;
        }
        #[cfg(any(windows, target_os = "macos"))]
        {
            let result = drag::start_drag(
                &self.window,
                drag::DragItem::Files(paths),
                drag::Image::Raw(download_actions::DRAG_PREVIEW.to_vec()),
                |_, _| {},
                drag::Options::default(),
            );
            if let Err(e) = result {
                log::warn!("sidebar file drag failed: {e}");
            }
        }
        #[cfg(not(any(windows, target_os = "macos")))]
        log::info!("dragging files out is not supported on this platform: {paths:?}");
    }
}

/// The space and folder a drop pins to, or `None` when the drop pins nothing.
fn drop_destination(
    kind: &str,
    id: Option<String>,
    current_space: &str,
) -> Option<(String, Option<String>)> {
    match (kind, id) {
        ("folder", Some(id)) => Some((current_space.to_string(), Some(id))),
        ("space", Some(id)) => Some((id, None)),
        ("pinned" | "tabs", _) => Some((current_space.to_string(), None)),
        _ => None,
    }
}

/// True when a path belongs to a completed download.
fn is_completed_download(path: &Path, downloads: &[DownloadEntry]) -> bool {
    downloads.iter().any(|download| {
        download.status == DownloadStatus::Completed && Path::new(&download.path) == path
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_completed_downloads_match_their_saved_path() {
        let path = Path::new("Downloads/report.pdf");
        let mut download = DownloadEntry::new(
            "id".into(),
            "https://example.test/report.pdf".into(),
            path,
            1,
            1,
        );
        download.status = DownloadStatus::Completed;
        assert!(is_completed_download(path, &[download.clone()]));
        assert!(!is_completed_download(
            Path::new("Downloads/other.pdf"),
            &[download.clone()]
        ));
        download.status = DownloadStatus::Failed;
        assert!(!is_completed_download(path, &[download]));
    }
}
