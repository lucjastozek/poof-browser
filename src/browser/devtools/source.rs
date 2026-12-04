//! Design to code, the browser's side: the panel asks for a plan, then for the write or the undo,
//! or for a Boost. The panel sends rules (a selector, a line and property/value pairs), never paths
//! or file contents; `plan` finds and checks the file. Nothing is written from a page message:
//! only from the trusted panel, and only for localhost pages.

use super::css_edit::valid_props;
use super::plan::{plan_edits, undo_group, write_plan, Applied, Planned, RULES_MAX};
use super::*;

const PLANS_MAX: usize = 4;
const UNDO_MAX: usize = 20;
const BOOST_CSS_MAX: usize = 20_000;

/// One stylesheet rule and the declarations to set in it, as the panel found them.
#[derive(Deserialize, Clone, Debug)]
pub(in crate::browser) struct RuleEdit {
    /// The address the stylesheet was loaded from (empty for a `<style>` element).
    pub sheet: String,
    pub selector: String,
    /// 0-based line of the rule in the stylesheet the page saw.
    #[serde(default)]
    pub line: u32,
    /// The rule is inside `@media`, `@supports`, `@container` or `@layer`.
    #[serde(default)]
    pub media: bool,
    /// The source files the stylesheet's own source map names (SCSS, CSS modules, ...).
    #[serde(default)]
    pub sources: Vec<String>,
    pub props: Vec<(String, String)>,
}

/// Declarations for one selector of a Boost.
#[derive(Deserialize, Clone, Debug)]
pub(in crate::browser) struct BoostRule {
    pub selector: String,
    pub props: Vec<(String, String)>,
}

/// Previewed changes waiting for "Write to code", what can still be undone, and the project
/// folders found for running localhost pages. Plans and undo remember the folder they used.
#[derive(Default)]
pub(in crate::browser) struct SourceState {
    plans: Vec<(u64, String, Vec<Planned>)>,
    undo: Vec<(String, Vec<Applied>)>,
    detected: HashMap<u16, PathBuf>,
    detecting: bool,
}

/// True for `localhost`, `127.0.0.1` and `[::1]` pages: the only ones whose code can be written.
fn is_local_url(address: &str) -> bool {
    url::Url::parse(address)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https"))
        .and_then(|u| u.host_str().map(str::to_string))
        .is_some_and(|host| matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]"))
}

fn boost_css(rules: &[BoostRule]) -> Option<String> {
    if rules.is_empty() || rules.len() > RULES_MAX {
        return None;
    }
    let mut out = String::new();
    for rule in rules {
        let selector = rule.selector.trim();
        if !ok_selector(selector) || selector.contains("/*") || !valid_props(&rule.props) {
            return None;
        }
        let decls: Vec<String> = rule
            .props
            .iter()
            .map(|(n, v)| format!("{n}: {};", v.trim()))
            .collect();
        out.push_str(&format!("{selector} {{ {} }}\n", decls.join(" ")));
    }
    (out.len() <= BOOST_CSS_MAX).then_some(out)
}

// ---- the browser's side ------------------------------------------------------------------------

impl SourceState {
    /// Forgets previews and folders found: servers come and go while DevTools is closed.
    pub(super) fn forget_plans(&mut self) {
        self.plans.clear();
        self.detected.clear();
    }
}

/// A folder as shown to the user: no `\\?\` prefix, `/` between names.
fn shown(folder: &str) -> String {
    folder
        .strip_prefix(r"\\?\")
        .unwrap_or(folder)
        .replace('\\', "/")
}

impl Browser {
    /// The address of the page DevTools is attached to.
    fn devtools_page_url(&self) -> Option<String> {
        let id = self.devtools_tab.as_deref()?;
        self.tabs.iter().find(|t| t.id == id).map(|t| t.url.clone())
    }

    /// The port of that page, when it is a localhost page.
    fn devtools_local_port(&self) -> Option<u16> {
        let address = self.devtools_page_url()?;
        if !is_local_url(&address) {
            return None;
        }
        url::Url::parse(&address).ok()?.port_or_known_default()
    }

    /// Folders that may hold the page's source, best first, each with where it came from: the
    /// one set in Settings, then the one found running on the page's port.
    fn project_roots(&self, port: u16) -> Vec<(String, String)> {
        let mut roots = Vec::new();
        if !self.p.project_folder.is_empty() {
            roots.push((
                self.p.project_folder.clone(),
                "set in Settings > Developer".to_string(),
            ));
        }
        if let Some(found) = self.devtools_source.detected.get(&port) {
            let folder = found.to_string_lossy().into_owned();
            roots.push((
                folder,
                format!("found from the program listening on port {port}"),
            ));
        }
        roots
    }

    fn source_reply(&self, callback: &str, reply: &Value) {
        self.devtools_run(&format!(
            "window.__devtools&&window.__devtools.{callback}({reply})"
        ));
    }

    fn tell_project(&self, folder: &Path) {
        let text = shown(&folder.to_string_lossy());
        let name = text.rsplit('/').next().unwrap_or("").to_string();
        self.source_reply("project", &json!({ "folder": text, "name": name }));
    }

    /// The panel asks which project runs on the page's port. The answer comes later, from a
    /// short thread (it starts system tools), as `UserEvent::DevProject`.
    pub(super) fn devtools_detect(&mut self, sheets: Vec<String>) {
        let Some(port) = self.devtools_local_port() else {
            return;
        };
        if let Some(found) = self.devtools_source.detected.get(&port).cloned() {
            return self.tell_project(&found);
        }
        if self.devtools_source.detecting {
            return;
        }
        self.devtools_source.detecting = true;
        let sheets: Vec<String> = sheets
            .into_iter()
            .filter(|s| s.len() <= 500)
            .take(40)
            .collect();
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let folder = super::project::detect(port, &sheets);
            let _ = proxy.send_event(UserEvent::DevProject { port, folder });
        });
    }

    pub(in crate::browser) fn on_dev_project(&mut self, port: u16, folder: Option<PathBuf>) {
        self.devtools_source.detecting = false;
        match folder {
            Some(found) => {
                self.devtools_source.detected.insert(port, found.clone());
                if self.devtools_local_port() == Some(port) {
                    self.tell_project(&found);
                }
            }
            None => self.source_reply("project", &json!({ "folder": null })),
        }
    }

    /// The panel asks what writing its changes to the project would do.
    pub(super) fn devtools_plan(&mut self, id: u64, rules: Vec<RuleEdit>) {
        let outcome = match self.devtools_local_port() {
            None => Err("Writing to code works only on localhost pages.".to_string()),
            Some(port) => {
                let roots = self.project_roots(port);
                if roots.is_empty() {
                    let why = if self.devtools_source.detecting {
                        "poof is still looking for the project folder. Try again in a moment."
                    } else {
                        "poof could not tell which project runs here. Start the dev server from your project folder, or set the folder in Settings > Developer."
                    };
                    Err(why.to_string())
                } else {
                    let mut first_error = String::new();
                    let mut found = None;
                    for (root, how) in roots {
                        match plan_edits(&root, &rules) {
                            Ok(planned) => {
                                found = Some((root, how, planned));
                                break;
                            }
                            Err(why) if first_error.is_empty() => first_error = why,
                            Err(_) => {}
                        }
                    }
                    found.ok_or(first_error)
                }
            }
        };
        let reply = match outcome {
            Ok((root, how, planned)) => {
                let files: Vec<Value> = planned
                    .iter()
                    .map(|p| {
                        json!({ "path": p.rel, "confidence": p.confidence.as_str(), "how": p.how, "diff": p.diff })
                    })
                    .collect();
                let state = &mut self.devtools_source;
                state.plans.retain(|(known, _, _)| *known != id);
                let shown_root = shown(&root);
                state.plans.push((id, root, planned));
                while state.plans.len() > PLANS_MAX {
                    state.plans.remove(0);
                }
                json!({ "id": id, "ok": true, "files": files, "root": shown_root, "rootHow": how })
            }
            Err(why) => json!({ "id": id, "ok": false, "why": why }),
        };
        self.source_reply("plan", &reply);
    }

    /// The user pressed "Write to code" for a plan they reviewed.
    pub(super) fn devtools_write(&mut self, id: u64) {
        let local = self.devtools_local_port().is_some();
        let at = self
            .devtools_source
            .plans
            .iter()
            .position(|(known, _, _)| *known == id);
        let outcome = match at {
            Some(_) if !local => Err("Writing to code works only on localhost pages.".to_string()),
            Some(at) => {
                let (_, root, planned) = self.devtools_source.plans.remove(at);
                write_plan(&root, &planned).map(|done| (root, done))
            }
            None => Err("That preview is gone. Press Implement in code again.".to_string()),
        };
        let reply = match outcome {
            Ok((root, done)) => {
                let files: Vec<String> = done.iter().map(|a| a.rel.clone()).collect();
                let undo = &mut self.devtools_source.undo;
                undo.push((root, done));
                while undo.len() > UNDO_MAX {
                    undo.remove(0);
                }
                json!({ "ok": true, "files": files })
            }
            Err(why) => json!({ "ok": false, "why": why }),
        };
        self.source_reply("written", &reply);
    }

    /// Puts back the last written change, if the files are still as it left them.
    pub(super) fn devtools_undo(&mut self) {
        let reply = match self.devtools_source.undo.pop() {
            None => json!({ "ok": false, "why": "There is nothing to undo." }),
            Some((root, group)) => match undo_group(&root, &group) {
                Ok(()) => {
                    let files: Vec<String> = group.iter().map(|a| a.rel.clone()).collect();
                    json!({ "ok": true, "undone": true, "files": files })
                }
                Err(why) => {
                    self.devtools_source.undo.push((root, group));
                    json!({ "ok": false, "why": why })
                }
            },
        };
        self.source_reply("written", &reply);
    }

    /// Keeps the changes as CSS in the Boost of the page's site.
    pub(super) fn devtools_boost(&mut self, rules: Vec<BoostRule>) {
        let host = self
            .devtools_page_url()
            .and_then(|u| crate::state::host_of(&u));
        let css = boost_css(&rules);
        let (Some(host), Some(css)) = (host, css) else {
            let why = "These changes cannot be kept as a Boost.";
            return self.source_reply("boosted", &json!({ "ok": false, "why": why }));
        };
        let existing = self.p.boosts.iter().find(|b| b.domain == host).cloned();
        let (enabled, mut all_css, js, zap) = match existing {
            Some(b) => (true, b.css, b.js, b.zap),
            None => (true, String::new(), String::new(), Vec::new()),
        };
        if !all_css.trim().is_empty() {
            all_css.push_str("\n\n");
        }
        all_css.push_str("/* from DevTools Design */\n");
        all_css.push_str(&css);
        self.save_boost(host.clone(), enabled, all_css, js, zap);
        let saved = self.p.boosts.iter().any(|b| b.domain == host);
        let reply = if saved {
            json!({ "ok": true, "host": host })
        } else {
            json!({ "ok": false, "why": "poof could not save the Boost." })
        };
        self.source_reply("boosted", &reply);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_local_pages_can_be_written() {
        assert!(is_local_url("http://localhost:5173/signup"));
        assert!(is_local_url("http://127.0.0.1:3000/"));
        assert!(is_local_url("http://[::1]:8080/"));
        assert!(!is_local_url("https://example.com/"));
        assert!(!is_local_url("http://localhost.evil.com/"));
        assert!(!is_local_url("file:///etc/passwd"));
    }

    #[test]
    fn boost_css_is_built_from_checked_parts_only() {
        let ok = BoostRule {
            selector: "#a > .b".into(),
            props: vec![("color".into(), "red".into())],
        };
        assert_eq!(boost_css(&[ok]).unwrap(), "#a > .b { color: red; }\n");
        let bad = BoostRule {
            selector: "a".into(),
            props: vec![("color".into(), "red; } x {".into())],
        };
        assert!(boost_css(&[bad]).is_none());
    }
}
