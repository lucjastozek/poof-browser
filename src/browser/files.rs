//! Files and folders from the computer pinned in the sidebar. They sit loose in a space's pinned
//! area or inside a folder, open with one click, and can be dragged out of the window to other
//! apps (a folder drags all its files at once, so a folder of photos can go straight to a mail).
//!
//! Dropping files on a folder or space pins them there. Completed downloads dropped on the tab
//! lists open as tabs; other files dropped on lists are pinned there.

use super::*;
use crate::state::SidebarFile;
use std::cell::RefCell;
use std::collections::HashSet;

/// Most files kept in the sidebar.
const FILES_MAX: usize = 300;
/// How often the sidebar re-checks that its files still exist.
const CHECK_EVERY: Duration = Duration::from_secs(10);
/// Types the browser shows itself; everything else opens in the system's default app.
const BROWSER_TYPES: &[&str] = &[
    "pdf", "png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico", "txt", "log", "json",
    "html", "htm", "xml", "mp3", "wav", "ogg", "mp4", "webm",
];

/// When the last existence check ran and which files were missing.
pub(super) type FileCheck = RefCell<(Option<Instant>, HashSet<String>)>;

fn name_of(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string())
}

impl Browser {
    /// The sidebar's files of one space, for the state pushed to the UI.
    pub(super) fn space_files(&self, space_id: &str) -> Vec<Value> {
        {
            let mut check = self.file_check.borrow_mut();
            if check.0.is_none_or(|t| t.elapsed() >= CHECK_EVERY) {
                check.0 = Some(Instant::now());
                check.1 = self
                    .p
                    .files
                    .iter()
                    .filter(|f| !std::path::Path::new(&f.path).exists())
                    .map(|f| f.id.clone())
                    .collect();
            }
        }
        let check = self.file_check.borrow();
        self.p
            .files
            .iter()
            .filter(|f| f.space_id == space_id)
            .map(|f| {
                let ext = std::path::Path::new(&f.path)
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase())
                    .unwrap_or_default();
                json!({
                    "id": f.id,
                    "name": name_of(&f.path),
                    "ext": ext,
                    "dir": f.dir,
                    "folder_id": f.folder_id,
                    "missing": check.1.contains(&f.id),
                })
            })
            .collect()
    }

    /// Pins `paths` to a space (loose) or to a folder of that space. Returns how many were new.
    pub(super) fn add_files(
        &mut self,
        paths: &[PathBuf],
        space_id: &str,
        folder_id: Option<String>,
    ) -> usize {
        if !self.p.spaces.iter().any(|s| s.id == space_id) {
            return 0;
        }
        let folder_id = folder_id.filter(|id| {
            self.p
                .folders
                .iter()
                .any(|f| &f.id == id && f.space_id == space_id && f.live.is_none())
        });
        let mut added = 0;
        for path in paths {
            if self.p.files.len() >= FILES_MAX {
                self.toast("The sidebar can hold 300 files. Remove some first.");
                break;
            }
            let Ok(meta) = std::fs::metadata(path) else {
                continue;
            };
            let text = path.to_string_lossy().into_owned();
            if let Some(existing) = self
                .p
                .files
                .iter_mut()
                .find(|f| f.space_id == space_id && f.path == text)
            {
                // Already pinned here: dropping it on a folder moves it there.
                if folder_id.is_some() {
                    existing.folder_id = folder_id.clone();
                }
                continue;
            }
            self.p.files.push(SidebarFile {
                id: new_id(),
                space_id: space_id.to_string(),
                folder_id: folder_id.clone(),
                path: text,
                dir: meta.is_dir(),
            });
            added += 1;
        }
        if added > 0 {
            self.save();
        }
        added
    }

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
        let current = self.p.current_space.clone();
        let target = match (kind, id) {
            ("folder", Some(id)) => Some((current.clone(), Some(id))),
            ("space", Some(id)) => Some((id, None)),
            ("pinned" | "tabs", _) => Some((current, None)),
            _ => None,
        };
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

    /// Opens a pinned file in its default app or, with `with_app`, in an app the user picks. A
    /// file that is gone is marked missing.
    pub(super) fn open_file(&mut self, id: &str, with_app: bool) {
        let Some(file) = self.p.files.iter().find(|f| f.id == id).cloned() else {
            return;
        };
        let path = PathBuf::from(&file.path);
        if !path.exists() {
            self.file_check.borrow_mut().1.insert(file.id);
            self.toast("That file was moved or deleted.");
            self.push_state();
            return;
        }
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if file.dir || with_app || !BROWSER_TYPES.contains(&ext.as_str()) {
            open_with_default_app(&path);
        } else if let Ok(address) = url::Url::from_file_path(&path) {
            self.on_external_launch(Some(address.to_string()));
        }
    }

    /// Shows a pinned file in the file manager.
    pub(super) fn reveal_file(&mut self, id: &str) {
        let Some(path) = self
            .p
            .files
            .iter()
            .find(|f| f.id == id)
            .map(|f| PathBuf::from(&f.path))
        else {
            return;
        };
        if path.exists() {
            reveal_in_file_manager(&path);
        } else if let Some(parent) = path.parent().filter(|p| p.is_dir()) {
            open_with_default_app(parent);
        } else {
            self.toast("That file was moved or deleted.");
        }
    }

    /// Moves a file into a folder of its space, or out of folders (`None`).
    pub(super) fn move_file(&mut self, id: &str, folder_id: Option<String>) {
        let Some(space) = self
            .p
            .files
            .iter()
            .find(|f| f.id == id)
            .map(|f| f.space_id.clone())
        else {
            return;
        };
        let folder_id = folder_id.filter(|fid| {
            self.p
                .folders
                .iter()
                .any(|f| &f.id == fid && f.space_id == space && f.live.is_none())
        });
        if let Some(f) = self.p.files.iter_mut().find(|f| f.id == id) {
            f.folder_id = folder_id;
            self.save();
        }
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
                drag::Image::Raw(downloads::DRAG_PREVIEW.to_vec()),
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
