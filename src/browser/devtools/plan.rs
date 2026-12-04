//! Design to code: finding the source file of a rule inside the linked project folder, planning
//! the edit (with a diff to review), and writing or undoing it safely.

use super::css_edit::{allowed_ext, apply_rule, unified_diff, uses_line_comments, valid_props};
use super::css_rules::blocks_for;
use super::source::RuleEdit;
use super::*;

pub(super) const RULES_MAX: usize = 8;
const FILE_MAX: u64 = 1 << 20;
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

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Confidence {
    Exact,
    Likely,
}

impl Confidence {
    pub(super) fn as_str(self) -> &'static str {
        match self {
            Self::Exact => "exact",
            Self::Likely => "likely",
        }
    }
}

/// A change to one file, ready to be shown and then written.
#[derive(Clone, Debug)]
pub(super) struct Planned {
    pub(super) path: PathBuf,
    pub(super) rel: String,
    pub(super) old: String,
    pub(super) new: String,
    pub(super) diff: String,
    pub(super) confidence: Confidence,
    pub(super) how: String,
}

/// A file that was written, with what is needed to put it back.
pub(super) struct Applied {
    pub(super) path: PathBuf,
    pub(super) rel: String,
    pub(super) old: String,
    pub(super) new: String,
}

// ---- finding the file --------------------------------------------------------------------------

fn read_text(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > FILE_MAX {
        return None;
    }
    fs::read_to_string(path).ok()
}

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
                let hit = read_text(&path).is_some_and(|t| {
                    !blocks_for(&t, selector, uses_line_comments(&path))
                        .0
                        .is_empty()
                });
                if hit {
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
fn from_source_map(root: &Path, source: &str) -> Option<PathBuf> {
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

/// The file a rule lives in, how it was found, and whether the stylesheet itself led to it.
fn locate(project: &str, root: &Path, rule: &RuleEdit) -> Result<(PathBuf, String, bool), String> {
    for source in &rule.sources {
        if let Some(real) = from_source_map(root, source) {
            let has_rule = allowed_ext(&real)
                && read_text(&real).is_some_and(|t| {
                    !blocks_for(&t, &rule.selector, uses_line_comments(&real))
                        .0
                        .is_empty()
                });
            if has_rule {
                return Ok((
                    real,
                    "Found through the style sheet's source map.".to_string(),
                    true,
                ));
            }
        }
    }
    if !rule.sheet.is_empty() {
        let file = super::super::editor::editor_file(project, &rule.sheet);
        if let Some(real) = file.and_then(|f| f.canonicalize().ok()) {
            let has_rule = allowed_ext(&real)
                && read_text(&real).is_some_and(|t| {
                    !blocks_for(&t, &rule.selector, uses_line_comments(&real))
                        .0
                        .is_empty()
                });
            if has_rule {
                let how = format!(
                    "Found through the stylesheet address {}.",
                    short_address(&rule.sheet)
                );
                return Ok((real, how, true));
            }
        }
    }
    let mut hits = search_project(root, &rule.selector);
    if hits.len() > 1 {
        // CSS modules put the file's name in the class (`SignupForm_primary__aB3dE`).
        let wanted = rule.selector.to_ascii_lowercase();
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
            Ok((
                real,
                "Found by searching the project folder for this selector.".to_string(),
                false,
            ))
        }
        [] => Err(format!(
            "No file in the project folder has a rule for {}.",
            rule.selector
        )),
        _ => Err(format!(
            "More than one file has a rule for {}. Copy the CSS and place it yourself.",
            rule.selector
        )),
    }
}

struct Draft {
    path: PathBuf,
    old: String,
    new: String,
    exact: bool,
    hows: Vec<String>,
}

/// Plans every rule: which file, what text, and a diff. Nothing is written.
pub(super) fn plan_edits(project: &str, rules: &[RuleEdit]) -> Result<Vec<Planned>, String> {
    if rules.is_empty() || rules.len() > RULES_MAX {
        return Err("There is nothing to write.".to_string());
    }
    let root = Path::new(project)
        .canonicalize()
        .map_err(|_| "The project folder is not available.".to_string())?;
    let mut drafts: Vec<Draft> = Vec::new();
    for rule in rules {
        if !ok_selector(&rule.selector) || !valid_props(&rule.props) {
            return Err("One of the changes cannot be written to code.".to_string());
        }
        let (path, how, from_sheet) = locate(project, &root, rule)?;
        let known = drafts.iter().position(|d| d.path == path);
        let at = match known {
            Some(at) => at,
            None => {
                let text =
                    read_text(&path).ok_or_else(|| "The file could not be read.".to_string())?;
                drafts.push(Draft {
                    path: path.clone(),
                    old: text.clone(),
                    new: text,
                    exact: true,
                    hows: vec![],
                });
                drafts.len() - 1
            }
        };
        let draft = &mut drafts[at];
        let (next, sure, mapped) = apply_rule(&draft.new, rule, uses_line_comments(&path))
            .ok_or_else(|| format!("Could not find {} again.", rule.selector))?;
        draft.new = next;
        draft.exact &= from_sheet && sure;
        if !draft.hows.contains(&how) {
            draft.hows.push(how);
        }
        if let Some(local) = mapped {
            let note =
                format!("CSS modules rename classes in the browser; matched {local} in the file.");
            if !draft.hows.contains(&note) {
                draft.hows.push(note);
            }
        }
    }
    let mut planned = Vec::new();
    for draft in drafts {
        if draft.old == draft.new {
            return Err("Those values are already in the file.".to_string());
        }
        let rel = draft
            .path
            .strip_prefix(&root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| draft.path.to_string_lossy().into_owned());
        planned.push(Planned {
            diff: unified_diff(&draft.old, &draft.new),
            confidence: if draft.exact {
                Confidence::Exact
            } else {
                Confidence::Likely
            },
            how: draft.hows.join(" "),
            path: draft.path,
            rel,
            old: draft.old,
            new: draft.new,
        });
    }
    Ok(planned)
}

// ---- writing and undoing -----------------------------------------------------------------------

fn write_atomically(path: &Path, text: &str) -> std::io::Result<()> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let temp = path.with_file_name(format!(".{name}.poof-tmp"));
    if let Err(error) = fs::write(&temp, text) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    match fs::rename(&temp, path) {
        Ok(()) => Ok(()),
        Err(error) => {
            let _ = fs::remove_file(&temp);
            Err(error)
        }
    }
}

/// The file is still in the project folder and holds exactly `expected`.
fn unchanged(project: &str, path: &Path, expected: &str) -> Result<(), String> {
    let root = Path::new(project)
        .canonicalize()
        .map_err(|_| "The project folder is not available.".to_string())?;
    let real = path
        .canonicalize()
        .map_err(|_| "The file is gone.".to_string())?;
    if !real.starts_with(&root) {
        return Err("That file is not in your project folder.".to_string());
    }
    match read_text(&real) {
        Some(now) if now == expected => Ok(()),
        _ => Err("The file changed on disk. Press Implement in code again.".to_string()),
    }
}

/// Writes every planned file, or none: a failure puts back what was already written.
pub(super) fn write_plan(project: &str, planned: &[Planned]) -> Result<Vec<Applied>, String> {
    for p in planned {
        unchanged(project, &p.path, &p.old)?;
    }
    let mut done: Vec<Applied> = Vec::new();
    for p in planned {
        if let Err(error) = write_atomically(&p.path, &p.new) {
            for earlier in done.iter().rev() {
                let _ = write_atomically(&earlier.path, &earlier.old);
            }
            return Err(format!("Could not write {}: {error}", p.rel));
        }
        done.push(Applied {
            path: p.path.clone(),
            rel: p.rel.clone(),
            old: p.old.clone(),
            new: p.new.clone(),
        });
    }
    Ok(done)
}

pub(super) fn undo_group(project: &str, group: &[Applied]) -> Result<(), String> {
    for a in group {
        unchanged(project, &a.path, &a.new)?;
    }
    for a in group {
        write_atomically(&a.path, &a.old)
            .map_err(|e| format!("Could not restore {}: {e}", a.rel))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(selector: &str, props: &[(&str, &str)]) -> RuleEdit {
        RuleEdit {
            sheet: String::new(),
            selector: selector.into(),
            line: 0,
            media: false,
            sources: Vec::new(),
            props: props
                .iter()
                .map(|(n, v)| (n.to_string(), v.to_string()))
                .collect(),
        }
    }

    struct Project(PathBuf);
    impl Project {
        fn new() -> Self {
            let base = std::env::temp_dir().join(format!("poof-source-{}", crate::state::new_id()));
            fs::create_dir_all(base.join("app/src")).unwrap();
            fs::write(
                base.join("app/src/app.css"),
                ".btn.primary {\n  padding: 12px 24px;\n}\n",
            )
            .unwrap();
            fs::write(
                base.join("secret.css"),
                ".btn.primary {\n  padding: 1px;\n}\n",
            )
            .unwrap();
            Self(base)
        }
        fn root(&self) -> String {
            self.0.join("app").to_string_lossy().to_string()
        }
    }
    impl Drop for Project {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn plans_writes_and_undoes_inside_the_project_only() {
        let project = Project::new();
        let root = project.root();
        let edit = RuleEdit {
            sheet: "http://localhost:5173/src/app.css?t=1".into(),
            ..rule(".btn.primary", &[("padding", "16px 24px")])
        };
        let planned = plan_edits(&root, &[edit]).unwrap();
        assert_eq!(planned.len(), 1);
        assert_eq!(planned[0].rel, "src/app.css");
        assert_eq!(planned[0].confidence, Confidence::Exact);
        assert!(planned[0].diff.contains("+  padding: 16px 24px;"));
        let done = write_plan(&root, &planned).unwrap();
        let file = project.0.join("app/src/app.css");
        assert!(fs::read_to_string(&file)
            .unwrap()
            .contains("padding: 16px 24px;"));
        assert!(
            write_plan(&root, &planned).is_err(),
            "a stale plan must not overwrite"
        );
        undo_group(&root, &done).unwrap();
        assert!(fs::read_to_string(&file)
            .unwrap()
            .contains("padding: 12px 24px;"));
    }

    #[test]
    fn css_module_files_are_found_by_their_scrambled_class() {
        let project = Project::new();
        fs::write(
            project.0.join("app/src/Form.module.css"),
            ".primary {\n  padding: 1px;\n}\n",
        )
        .unwrap();
        fs::write(
            project.0.join("app/src/Other.module.css"),
            ".primary {\n  padding: 2px;\n}\n",
        )
        .unwrap();
        let edit = RuleEdit {
            sheet: "http://localhost:5173/src/Form.module.css?used".into(),
            ..rule("._primary_1x9yz_12", &[("padding", "9px")])
        };
        let planned = plan_edits(&project.root(), &[edit]).unwrap();
        assert_eq!(planned[0].rel, "src/Form.module.css");
        assert_eq!(planned[0].confidence, Confidence::Exact);
        assert!(planned[0].how.contains("matched .primary"));
        let by_name = rule(".Form_primary__aB3dE", &[("padding", "9px")]);
        let planned = plan_edits(&project.root(), &[by_name]).unwrap();
        assert_eq!(planned[0].rel, "src/Form.module.css");
    }

    #[test]
    fn a_source_map_names_the_file_among_look_alikes() {
        let project = Project::new();
        let scss = ".card {\n  padding: 8px;\n  &__title {\n    padding: 1px;\n  }\n}\n";
        fs::write(project.0.join("app/src/App.scss"), scss).unwrap();
        fs::write(project.0.join("app/src/Other.scss"), scss).unwrap();
        for source in [
            "webpack://x/./src/App.scss",
            "../../../../code/app/src/App.scss?used",
            "C:\\Users\\me\\proj\\src\\App.scss",
        ] {
            let edit = RuleEdit {
                sources: vec![source.into()],
                ..rule(".card__title", &[("padding", "9px")])
            };
            let planned = plan_edits(&project.root(), &[edit]).unwrap();
            assert_eq!(planned[0].rel, "src/App.scss", "{source}");
            assert_eq!(planned[0].confidence, Confidence::Exact);
            assert!(planned[0].new.contains("&__title {\n    padding: 9px;"));
        }
        // Without the map there are two candidates and poof refuses to guess.
        assert!(plan_edits(
            &project.root(),
            &[rule(".card__title", &[("padding", "9px")])]
        )
        .is_err());
        // A map entry cannot lead outside the project.
        let outside = project
            .0
            .join("secret.css")
            .to_string_lossy()
            .replace('\\', "/");
        assert!(from_source_map(
            &Path::new(&project.root()).canonicalize().unwrap(),
            &outside
        )
        .is_none());
    }

    #[test]
    fn a_file_outside_the_project_is_never_planned() {
        let project = Project::new();
        let outside = url::Url::from_file_path(project.0.join("secret.css")).unwrap();
        let edit = RuleEdit {
            sheet: outside.to_string(),
            ..rule(".btn.primary", &[("padding", "2px")])
        };
        // The search still finds the project's own rule, never the file outside it.
        let planned = plan_edits(&project.root(), &[edit]).unwrap();
        assert_eq!(planned[0].rel, "src/app.css");
        assert_eq!(planned[0].confidence, Confidence::Likely);
    }
}
