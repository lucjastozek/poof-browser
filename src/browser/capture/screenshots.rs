//! Screenshots the system makes (Print Screen, Snipping Tool): found in its folders and added
//! to the Screenshots list.

use super::*;

/// Folders where the system saves screenshots: the first is also where Poof saves its own.
fn watched_dirs() -> Vec<PathBuf> {
    let mut dirs_out = Vec::new();
    #[cfg(target_os = "macos")]
    {
        let custom = std::process::Command::new("defaults")
            .args(["read", "com.apple.screencapture", "location"])
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty());
        if let Some(path) = custom {
            let path = match path.strip_prefix("~/") {
                Some(rest) => dirs::home_dir().map(|h| h.join(rest)).unwrap_or_default(),
                None => PathBuf::from(path),
            };
            dirs_out.push(path);
        }
        dirs_out.extend(dirs::desktop_dir());
    }
    #[cfg(not(target_os = "macos"))]
    if let Some(pictures) = dirs::picture_dir() {
        dirs_out.push(pictures.join("Screenshots"));
    }
    dirs_out.retain(|d| d.is_dir() || d.parent().is_some_and(Path::is_dir));
    dirs_out
}

/// A file the system's screenshot tool made: Windows “Screenshot (3).png” / “Screenshot 2026-…”,
/// macOS “Screenshot …” (older: “Screen Shot …”). Hidden temporary files are ignored.
fn is_system_screenshot(name: &str) -> bool {
    let lower = name.to_lowercase();
    !name.starts_with('.')
        && (name.starts_with("Screenshot") || name.starts_with("Screen Shot"))
        && [".png", ".jpg", ".jpeg"].iter().any(|e| lower.ends_with(e))
}

/// Maps each system screenshot file in `dir` to its size, so a later scan can tell which one is
/// new.
fn scan(dir: &Path) -> HashMap<PathBuf, u64> {
    let mut found = HashMap::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return found;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_system_screenshot(&name) {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                found.insert(entry.path(), meta.len());
            }
        }
    }
    found
}

/// Watches the screenshot folders and reports each new screenshot once its file is complete
/// (its size stayed the same between two checks). Files that exist at start are not reported.
pub(in crate::browser) fn spawn_screenshot_watch(proxy: EventLoopProxy<UserEvent>) {
    let spawned = std::thread::Builder::new()
        .name("screenshot-watch".into())
        .spawn(move || {
            let mut seen: HashSet<PathBuf> = HashSet::new();
            let mut waiting: HashMap<PathBuf, u64> = HashMap::new();
            let mut first = true;
            loop {
                for dir in watched_dirs() {
                    for (path, size) in scan(&dir) {
                        if first {
                            seen.insert(path);
                        } else if !seen.contains(&path) && size > 0 {
                            if waiting.get(&path) == Some(&size) {
                                waiting.remove(&path);
                                seen.insert(path.clone());
                                if proxy.send_event(UserEvent::SystemScreenshot(path)).is_err() {
                                    return;
                                }
                            } else {
                                waiting.insert(path, size);
                            }
                        }
                    }
                }
                first = false;
                std::thread::sleep(Duration::from_secs(2));
            }
        });
    if let Err(e) = spawned {
        log::warn!("screenshot watcher not started: {e}");
    }
}
/// Where the system saves screenshots (and where Poof's own captures go, in a sub-folder).
pub(super) fn shots_dir() -> PathBuf {
    watched_dirs()
        .into_iter()
        .next()
        .unwrap_or_else(std::env::temp_dir)
}
