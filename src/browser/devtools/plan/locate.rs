//! Finding the file a rule lives in: through its source map, its stylesheet's address, or a search.

use super::super::css_edit::{allowed_ext, uses_line_comments};
use super::super::css_rules::blocks_for;
use super::super::source::RuleEdit;
use super::{read_text, *};
use std::{
    fs,
    path::{Path, PathBuf},
};

const SEARCH_FILES_MAX: usize = 2000;
const SEARCH_HITS_MAX: usize = 6;

const SKIPPED_DIRS: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "coverage",
    "vendor",
];

/// Files in the project folder that hold a rule for `selector`. Symlinks are not followed and
/// build folders are skipped; the search stops after a fixed number of files.
fn search_project(root: &Path, selector: &str) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    let mut visited = 0usize;
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let path = entry.path();
            if kind.is_dir() {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                if !name.starts_with('.') && !SKIPPED_DIRS.contains(&&*name) {
                    stack.push(path);
                }
            } else if kind.is_file() && allowed_ext(&path) {
                visited += 1;
                if visited > SEARCH_FILES_MAX {
                    return found;
                }
                if file_has_rule(&path, selector) {
                    found.push(path);
                    if found.len() >= SEARCH_HITS_MAX {
                        return found;
                    }
                }
            }
        }
    }
    found
}
/// True when the file's name (without `.module` and the extension) is part of `selector`.
fn stem_in(path: &Path, selector: &str) -> bool {
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let stem = stem.trim_end_matches(".module");
    stem.len() >= 3 && selector.contains(stem)
}

fn short_address(address: &str) -> &str {
    address.split(['?', '#']).next().unwrap_or(address)
}

/// The project file a source-map entry names. Entries are written many ways
/// (`webpack://app/./src/App.scss`, `../../src/App.scss`, `C:/code/app/src/App.scss`), so the path
/// is tried from its longest tail down until a file of that name exists in the project.
pub(super) fn from_source_map(root: &Path, source: &str) -> Option<PathBuf> {
    let text = source.replace('\\', "/");
    let text = text.split(['?', '#']).next().unwrap_or("");
    if text.contains("/node_modules/") {
        return None;
    }
    let without_scheme = text.split_once("://").map_or(text, |(_, rest)| rest);
    let segments: Vec<&str> = without_scheme
        .split('/')
        .filter(|s| !s.is_empty() && *s != "." && *s != "..")
        .collect();
    for start in 0..segments.len() {
        let candidate = root.join(segments[start..].join("/"));
        if let Ok(real) = candidate.canonicalize() {
            if real.is_file() && real.starts_with(root) {
                return Some(real);
            }
        }
    }
    None
}

/// True when `path` is a stylesheet poof reads and it holds a rule for `selector`.
fn file_has_rule(path: &Path, selector: &str) -> bool {
    allowed_ext(path)
        && read_text(path).is_some_and(|t| {
            !blocks_for(&t, selector, uses_line_comments(path))
                .0
                .is_empty()
        })
}

/// The file a rule lives in, how it was found, and whether the stylesheet itself led to it.
pub(super) fn locate_rule(
    project: &str,
    root: &Path,
    rule: &RuleEdit,
) -> Result<(PathBuf, String, bool), String> {
    for source in &rule.sources {
        if let Some(real) = from_source_map(root, source) {
            if file_has_rule(&real, &rule.selector) {
                let how = "Found through the style sheet's source map.".to_string();
                return Ok((real, how, true));
            }
        }
    }
    if !rule.sheet.is_empty() {
        let file = crate::browser::editor::editor_file(project, &rule.sheet);
        if let Some(real) = file.and_then(|f| f.canonicalize().ok()) {
            if file_has_rule(&real, &rule.selector) {
                let how = format!(
                    "Found through the stylesheet address {}.",
                    short_address(&rule.sheet)
                );
                return Ok((real, how, true));
            }
        }
    }
    search_result(root, &rule.selector)
}

/// Finds the rule by searching the project; only a single match is trusted.
fn search_result(root: &Path, selector: &str) -> Result<(PathBuf, String, bool), String> {
    let mut hits = search_project(root, selector);
    if hits.len() > 1 {
        // CSS modules put the file's name in the class (`SignupForm_primary__aB3dE`).
        let wanted = selector.to_ascii_lowercase();
        let named: Vec<PathBuf> = hits
            .iter()
            .filter(|p| stem_in(p, &wanted))
            .cloned()
            .collect();
        if named.len() == 1 {
            hits = named;
        }
    }
    match hits.as_slice() {
        [one] => {
            let real = one
                .canonicalize()
                .map_err(|_| "The file is gone.".to_string())?;
            let how = "Found by searching the project folder for this selector.".to_string();
            Ok((real, how, false))
        }
        [] => Err(format!(
            "No file in the project folder has a rule for {selector}."
        )),
        _ => Err(format!(
            "More than one file has a rule for {selector}. Copy the CSS and place it yourself."
        )),
    }
}
