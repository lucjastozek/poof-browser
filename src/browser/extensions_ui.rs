//! Browser extensions as seen from the browser: preinstalling, installing and listing them.

use super::*;

impl Browser {
    /// Starts the install of each bundled extension that has not been installed before.
    pub(super) fn preinstall(&mut self) {
        for id in store::PREINSTALL {
            let id = id.to_string();
            if self.p.preinstalled.contains(&id) {
                continue;
            }
            if self
                .root
                .join("extensions")
                .join(&id)
                .join("manifest.json")
                .is_file()
            {
                self.p.preinstalled.push(id);
            } else {
                self.spawn_install(id);
            }
        }
    }

    /// Installs a Web Store extension on a thread and reports the result as
    /// `UserEvent::ExtResult`.
    /// The "Add to poof" button of a Web Store detail page: installs the extension of that page's
    /// address (see store::detail_page_id). Anything else is refused.
    pub(super) fn on_store_install(&mut self, tab: &str) {
        let url = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .map(|t| t.url.clone())
            .unwrap_or_default();
        match store::detail_page_id(&url) {
            Some(id) => {
                self.toast("Installing extension…");
                self.spawn_install(id);
            }
            None => {
                log::warn!("an install request from a page that is not a Web Store detail page")
            }
        }
    }

    pub(super) fn spawn_install(&self, id: String) {
        let root = self.root.clone();
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let ev = match store::install(&root, &id) {
                Ok((dir, name)) => UserEvent::ExtResult {
                    ok: true,
                    msg: format!("Installed {name}"),
                    dir: Some(dir),
                    id: Some(id),
                },
                Err(e) => UserEvent::ExtResult {
                    ok: false,
                    msg: format!("Couldn’t install: {e}"),
                    dir: None,
                    id: Some(id),
                },
            };
            let _ = proxy.send_event(ev);
        });
    }

    pub(super) fn push_exts(&self) {
        let list: Vec<Value> = store::list(&self.root)
            .iter()
            .map(|e| {
                let mut v = serde_json::to_value(e).unwrap_or(Value::Null);
                if let Some(map) = v.as_object_mut() {
                    map.insert(
                        "enabled".into(),
                        json!(!self.p.disabled_exts.contains(&e.dir)),
                    );
                    map.insert("pinned".into(), json!(self.p.pinned_exts.contains(&e.dir)));
                }
                v
            })
            .collect();
        let list = serde_json::to_string(&list).unwrap_or_else(|_| "[]".into());
        let _ = self
            .sidebar
            .evaluate_script(&format!("window.__setExts&&window.__setExts({list})"));
    }

    /// Whether the user turned this extension off (its folder is `dir`).
    pub(super) fn ext_disabled(&self, dir: &std::path::Path) -> bool {
        let Some(name) = dir.file_name() else {
            return false;
        };
        let name = name.to_string_lossy();
        self.p.disabled_exts.iter().any(|d| d.as_str() == &*name)
    }
}
