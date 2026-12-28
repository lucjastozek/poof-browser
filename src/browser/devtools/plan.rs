//! Design to code: the edit each rule needs (which file, what text, a diff to review), and the
//! write or undo of a reviewed plan.

mod diff;
mod locate;
#[cfg(test)]
mod tests;

use super::css_edit::{apply_rule, uses_line_comments, valid_props};
use super::source::RuleEdit;
use super::*;
use diff::unified_diff;
use locate::locate_rule;

pub(super) const RULES_MAX: usize = 8;
const FILE_MAX: u64 = 1 << 20;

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

fn read_text(path: &Path) -> Option<String> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > FILE_MAX {
        return None;
    }
    fs::read_to_string(path).ok()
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
        let (path, how, from_sheet) = locate_rule(project, &root, rule)?;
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
