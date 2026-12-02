//! "Open in editor": turns a source address from DevTools (a stack trace line, a Sources file)
//! into a file in the project folder and opens it in VS Code or Cursor through their
//! `vscode://file/...` and `cursor://file/...` links.

use super::*;

/// Where a source address points, before it is checked against the disk.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum SourcePath {
    /// Relative to the project folder.
    Project(String),
    /// A full path (a `file:` address or a Vite `/@fs/` path).
    Absolute(PathBuf),
}

/// Decodes `%XX` escapes in a URL path; invalid escapes are kept as they are.
fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(v) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A relative path made only of normal segments (no `..`, no empty parts).
fn safe_relative(path: &str) -> Option<String> {
    let path = path.trim_start_matches('/');
    let ok = !path.is_empty()
        && path
            .split('/')
            .all(|seg| !seg.is_empty() && seg != ".." && seg != "." && !seg.contains('\\'));
    ok.then(|| path.to_string())
}

/// Reads a DevTools source address. Query strings and fragments (Vite's `?t=123`) are dropped.
pub(super) fn source_path(address: &str) -> Option<SourcePath> {
    let address = address.split(['?', '#']).next()?;
    // `Url::parse` resolves `..` before `safe_relative` sees the path, so a parent segment has
    // to be refused in the address as written (also when percent-encoded).
    if address.split('/').any(|seg| percent_decode(seg) == "..") {
        return None;
    }
    if let Some(rest) = address
        .strip_prefix("webpack-internal:///")
        .or_else(|| address.strip_prefix("webpack://"))
    {
        let rest = percent_decode(rest);
        let inner = match rest.split_once("/./") {
            Some((_, after)) => after.to_string(),
            None => rest.trim_start_matches("./").to_string(),
        };
        return safe_relative(&inner).map(SourcePath::Project);
    }
    let parsed = url::Url::parse(address).ok()?;
    match parsed.scheme() {
        "file" => parsed.to_file_path().ok().map(SourcePath::Absolute),
        "http" | "https" => {
            let path = percent_decode(parsed.path());
            if let Some(abs) = path.strip_prefix("/@fs/") {
                let abs = if abs.chars().nth(1) == Some(':') {
                    abs.to_string()
                } else {
                    format!("/{abs}")
                };
                return Some(SourcePath::Absolute(PathBuf::from(abs)));
            }
            safe_relative(&path).map(SourcePath::Project)
        }
        _ => None,
    }
}

/// The existing file in the project folder a source address stands for, or `None`. A page can
/// make DevTools show any address (`file:` or `/@fs/` included), so a file outside the project
/// folder is refused, symlinks followed.
pub(super) fn editor_file(project: &str, address: &str) -> Option<PathBuf> {
    if project.is_empty() {
        return None;
    }
    let root = Path::new(project).canonicalize().ok()?;
    let file = match source_path(address)? {
        SourcePath::Project(rel) => root.join(rel),
        SourcePath::Absolute(path) => path,
    };
    let resolved = file.canonicalize().ok()?;
    (resolved.is_file() && resolved.starts_with(&root)).then_some(file)
}

/// `vscode://file/<path>:<line>:<column>` (or `cursor://`).
pub(super) fn editor_link(editor: &str, file: &Path, line: u32, column: u32) -> Option<String> {
    let scheme = match editor {
        "cursor" => "cursor",
        _ => "vscode",
    };
    let path = url::Url::from_file_path(file).ok()?;
    Some(format!(
        "{scheme}://file{}:{}:{}",
        path.path(),
        line.max(1),
        column.max(1)
    ))
}

impl Browser {
    /// Opens a file reported by DevTools in the user's editor. Without a project folder, it
    /// points the user to Settings instead.
    pub(super) fn open_in_editor(&mut self, target: EditorTarget) {
        let Some(file) = editor_file(&self.p.project_folder, &target.u) else {
            if self.p.project_folder.is_empty() {
                self.toast(
                    "Set your project folder in Settings > Developer to open files in your editor.",
                );
            } else {
                self.toast("That file isn’t in your project folder.");
            }
            return;
        };
        match editor_link(&self.p.editor, &file, target.l, target.c) {
            Some(link) => open_with_default_app(Path::new(&link)),
            None => self.toast("Could not build an editor link for that file."),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vite_and_webpack_addresses() {
        assert_eq!(
            source_path("http://localhost:5173/src/main.tsx?t=17"),
            Some(SourcePath::Project("src/main.tsx".into()))
        );
        assert_eq!(
            source_path("webpack://app/./src/App%20x.js"),
            Some(SourcePath::Project("src/App x.js".into()))
        );
    }

    #[test]
    fn only_files_inside_the_project_folder_open() {
        let base = std::env::temp_dir().join(format!("poof-editor-{}", crate::state::new_id()));
        let project = base.join("app");
        fs::create_dir_all(project.join("src")).unwrap();
        fs::write(project.join("src/main.js"), "x").unwrap();
        fs::write(base.join("secret.txt"), "x").unwrap();
        let root = project.to_string_lossy().to_string();
        let inside = url::Url::from_file_path(project.join("src/main.js")).unwrap();
        let outside = url::Url::from_file_path(base.join("secret.txt")).unwrap();
        assert!(editor_file(&root, "webpack://app/./src/main.js").is_some());
        assert!(editor_file(&root, inside.as_str()).is_some());
        assert!(editor_file(&root, outside.as_str()).is_none());
        assert!(editor_file(&root, &format!("http://localhost/@fs{}", outside.path())).is_none());
        assert!(editor_file("", inside.as_str()).is_none());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn parent_segments_are_refused() {
        assert_eq!(source_path("http://localhost/a/../../secret"), None);
        assert_eq!(source_path("javascript:alert(1)"), None);
    }

    #[cfg(not(windows))]
    #[test]
    fn link_has_line_and_column() {
        let link = editor_link("cursor", Path::new("/tmp/a b.js"), 12, 0).unwrap();
        assert_eq!(link, "cursor://file/tmp/a%20b.js:12:1");
    }
}
