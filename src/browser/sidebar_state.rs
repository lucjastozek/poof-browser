//! The state snapshot pushed to the sidebar UI, and the suggestions it shows.

use super::*;

/// Most sites offered as address bar suggestions.
const SUGGESTIONS_MAX: usize = 40;
/// Most media rows (tabs playing in the background) the mini player lists.
const MEDIA_ROWS_MAX: usize = 3;

impl Browser {
    /// The sites the user has visited, most used first. Nothing is added that the user did not visit.
    pub(super) fn suggestions(&self) -> Vec<Value> {
        let mut user: Vec<_> = self.p.sites.iter().collect();
        user.sort_by(|a, b| b.1.count.cmp(&a.1.count).then(a.0.cmp(b.0)));
        user.into_iter()
            .take(SUGGESTIONS_MAX)
            .map(|(host, s)| json!({"label": host, "url": s.url, "favicon": s.favicon, "visits": s.count}))
            .collect()
    }

    /// Suggestions are rebuilt only after visit stats changed, not on every state push.
    pub(super) fn suggestions_cached(&self) -> std::cell::Ref<'_, [Value]> {
        if self.sugg_cache.borrow().is_none() {
            let fresh = self.suggestions();
            *self.sugg_cache.borrow_mut() = Some(fresh);
        }
        std::cell::Ref::map(self.sugg_cache.borrow(), |cache| {
            cache.as_deref().unwrap_or(&[])
        })
    }

    /// What the sidebar lists for one space: favorites (shared by its profile), pinned tabs,
    /// loose tabs and folders. Used for the current space's state and for swipe previews.
    pub(super) fn space_view(&self, sp: &Space) -> serde_json::Map<String, Value> {
        let row = |t: &Tab| {
            json!({
                "id": t.id, "title": t.display_title(), "url": t.url,
                "favicon": t.favicon, "loaded": t.webview.is_some(), "folder_id": t.folder_id,
                "awake": t.keep_awake,
                "loading": t.loading && t.webview.is_some(),
                "dev": is_dev_url(&t.url),
                "errors": self.tab_errors.get(&t.id).copied().unwrap_or(0)
            })
        };
        let in_space = |k: Kind| -> Vec<_> {
            self.tabs
                .iter()
                .filter(|t| t.kind == k && t.space_id.as_deref() == Some(sp.id.as_str()))
                .map(row)
                .collect()
        };
        let favorites: Vec<_> = self
            .tabs
            .iter()
            .filter(|t| t.kind == Kind::Favorite && t.profile_id == sp.profile_id)
            .map(row)
            .collect();
        let folders: Vec<_> = self
            .p
            .folders
            .iter()
            .filter(|f| f.space_id == sp.id)
            .collect();
        let mut view = serde_json::Map::new();
        view.insert("favorites".into(), json!(favorites));
        view.insert("pinned".into(), json!(in_space(Kind::Pinned)));
        view.insert("tabs".into(), json!(in_space(Kind::Normal)));
        view.insert("folders".into(), json!(folders));
        view.insert("files".into(), json!(self.space_files(&sp.id)));
        view
    }

    /// Every space's lists, keyed by space id, for the sidebar's swipe carousel. Sent on request
    /// only (never with the regular state), so ordinary pushes stay small.
    pub(super) fn push_space_snapshots(&self) {
        let all: serde_json::Map<String, Value> = self
            .p
            .spaces
            .iter()
            .map(|sp| (sp.id.clone(), Value::Object(self.space_view(sp))))
            .collect();
        let payload = Value::Object(all).to_string();
        let _ = self
            .sidebar
            .evaluate_script(&format!("window.__setSnaps&&window.__setSnaps({payload})"));
    }

    /// Media in tabs that are not showing, for the sidebar's mini player.
    fn media_rows(&self) -> Vec<Value> {
        let mut rows: Vec<_> = self
            .tabs
            .iter()
            .filter(|t| t.webview.is_some() && self.visible.as_deref() != Some(t.id.as_str()))
            .filter_map(|t| {
                let (playing, title, artist) = self.media.get(&t.id)?;
                Some(json!({
                    "id": t.id, "url": t.url, "favicon": t.favicon,
                    "playing": playing, "title": title, "artist": artist
                }))
            })
            .collect();
        rows.truncate(MEDIA_ROWS_MAX);
        rows
    }

    pub(super) fn push_state(&self) {
        let sp = self.cur_space();
        let view = self.space_view(sp);
        let url = self
            .visible_tab()
            .map(|t| t.url.clone())
            .unwrap_or_default();

        let sugg_ref = self.suggestions_cached();
        let sugg: &[Value] = &sugg_ref;
        let mut state = json!({
            "profiles": self.p.profiles,
            "spaces": self.p.spaces,
            "current": sp.id,
            "active": self.visible,
            "switching": self.switching_space.get(),
            "url": url,
            "suggestions": sugg,
            "theme": self.p.theme,
            "auto_pip": self.p.auto_pip,
            "search_engine": self.p.search_engine,
            "search_engines": search::ENGINES.iter().map(|(id, name, _)| json!({"id": id, "name": name})).collect::<Vec<_>>(),
            "shortcuts": shortcuts::describe(&self.p.shortcuts),
            "restore_tabs": self.p.restore_tabs,
            "link_rules": self.p.link_rules,
            "boosts": self.p.boosts,
            "mini_window": self.p.mini_window,
            "peek_links": self.p.peek_links,
            "feedback_sound": self.p.feedback_sound,
            "media": self.media_rows(),
            "link_fallback": self.p.link_fallback,
            "save_passwords": self.p.save_passwords,
            "sidebar_collapsed": self.p.sidebar_collapsed,
            "sidebar_width": self.p.sidebar_width,
            "sidebar_compact": self.p.sidebar_compact,
            "hints": self.hints_json(),
            "schedules": self.p.schedules,
            "devtools_open": self.devtools_open,
            "devtools_position": self.p.devtools_position,
            "devtools_size": self.p.devtools_size,
            "sidebar_peek": self.peek,
            "split": self.split.as_ref().map(|s| json!({"a": s.a, "b": s.b, "stacked": s.stacked})),
            "splits": self.saved_split_json(),
            "profile_cleanup": self.profile_cleanup_json(&sp.profile_id),
        });
        drop(sugg_ref);
        if let Some(fields) = state.as_object_mut() {
            fields.extend(view);
            self.insert_extra_state_fields(fields);
        }
        self.send_state_if_changed(&state);
    }

    /// Which empty-list tips the sidebar shows. A tip never comes back once its feature has been used
    /// in any space.
    fn hints_json(&self) -> Value {
        let tips_wanted = TIP_TABS_OPENED.contains(&self.p.tabs_opened);
        json!({
            "favorites": tips_wanted
                && !(self.p.used_favorites || self.tabs.iter().any(|t| t.kind == Kind::Favorite)),
            "pinned": tips_wanted
                && !(self.p.used_pinned || self.tabs.iter().any(|t| t.kind == Kind::Pinned)),
        })
    }

    /// The remembered splits whose two tabs still exist.
    fn saved_split_json(&self) -> Vec<Value> {
        self.saved_splits
            .iter()
            .filter(|s| self.tab_by_id(&s.a).is_some() && self.tab_by_id(&s.b).is_some())
            .map(|s| json!({"a": s.a, "b": s.b}))
            .collect()
    }

    /// The profile's retention settings, or an empty object when the profile is gone.
    fn profile_cleanup_json(&self, profile_id: &str) -> Value {
        self.p
            .profiles
            .iter()
            .find(|p| p.id == profile_id)
            .map(|p| {
                json!({
                    "tab_retention_hours": p.tab_retention_hours,
                    "cookie_retention_hours": p.cookie_retention_hours,
                    "cache_retention_hours": p.cache_retention_hours,
                    "history_retention_hours": p.history_retention_hours
                })
            })
            .unwrap_or_else(|| json!({}))
    }

    /// Fields kept out of the big `json!` in `push_state`, which is at the macro recursion limit.
    fn insert_extra_state_fields(&self, fields: &mut serde_json::Map<String, Value>) {
        let loading = self.visible_tab().is_some_and(|t| t.loading);
        fields.insert("ui_scale".into(), json!(self.p.ui_scale));
        fields.insert("loading".into(), json!(loading));
        fields.insert("high_contrast".into(), json!(self.p.high_contrast));
        fields.insert("reading".into(), json!(self.p.reading));
        fields.insert("site_zoom".into(), json!(self.p.site_zoom));
        fields.insert("site_overrides".into(), json!(self.p.site_overrides));
        fields.insert("override_presets".into(), json!(self.p.override_presets));
        fields.insert("project_folder".into(), json!(self.p.project_folder));
        fields.insert("dev_reload".into(), json!(self.p.dev_reload));
        fields.insert("editor".into(), json!(self.p.editor));
        fields.insert("dev_space".into(), json!(self.p.dev_space));
        fields.insert("welcome".into(), json!(!self.p.welcome_done));
    }

    /// Sends the state to the sidebar, unless it is the same as the last state sent.
    fn send_state_if_changed(&self, state: &Value) {
        let payload = state.to_string();
        let mut hasher = DefaultHasher::new();
        payload.hash(&mut hasher);
        let digest = hasher.finish().max(1);
        self.last_push.set(Instant::now());
        self.state_dirty.set(false);
        if self.last_state_hash.get() == digest {
            return;
        }
        if self
            .sidebar
            .evaluate_script(&format!("window.__setState({payload})"))
            .is_ok()
        {
            self.last_state_hash.set(digest);
        }
    }

    /// A toast with a "change" button that opens the settings tab where the cause can be edited.
    pub(super) fn toast_change(&self, msg: &str, tab: &str) {
        let m = serde_json::to_string(msg).unwrap_or_default();
        let t = serde_json::to_string(tab).unwrap_or_default();
        let _ = self.sidebar.evaluate_script(&format!(
            "window.__changeToast&&window.__changeToast({m},{t})"
        ));
    }

    pub(super) fn toast(&self, msg: &str) {
        let m = serde_json::to_string(msg).unwrap_or_default();
        let _ = self
            .sidebar
            .evaluate_script(&format!("window.__toast&&window.__toast({m})"));
    }
}
