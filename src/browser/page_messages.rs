//! Messages from web pages. UNTRUSTED: strict parsing, size limits, own-tab only.

use super::*;

/// Largest message a page may send, in bytes.
const PAGE_MSG_MAX_BYTES: usize = 700_000;
/// Longest address a page may ask the browser to open or peek.
const PAGE_URL_MAX: usize = 4096;
/// Largest problem count shown for a tab (console errors, failed requests).
const PROBLEM_COUNT_MAX: u32 = 999;
/// Longest capture stamp kept, in characters.
const CAPTURE_STAMP_MAX: usize = 24;

/// Whether handling this message can change the sidebar, so the sidebar must be pushed afterwards.
fn page_msg_changes_sidebar(msg: &PageMsg) -> bool {
    matches!(
        msg,
        PageMsg::OpenBackground { .. }
            | PageMsg::Problems { .. }
            | PageMsg::Meta { .. }
            | PageMsg::Favicon { .. }
            | PageMsg::Fullscreen { .. }
            | PageMsg::BoostZap { .. }
            | PageMsg::Media { .. }
            | PageMsg::Focus
            | PageMsg::StoreInstall
    )
}

/// Keeps a capture's stamp to plain characters, since it goes into a file name.
fn set_capture_stamp(stamp: &str) {
    if let Ok(mut current) = capture::STAMP.lock() {
        *current = stamp
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || " .-".contains(*c))
            .take(CAPTURE_STAMP_MAX)
            .collect();
    }
}

impl Browser {
    /// Handles one message from a page. Messages are untrusted: strict parsing, size limits, own-tab only.
    pub(super) fn handle_page(&mut self, tab: &str, body: &str) {
        if body.len() > PAGE_MSG_MAX_BYTES {
            return;
        }
        let Ok(msg) = serde_json::from_str::<PageMsg>(body) else {
            return;
        };
        let changes_sidebar = page_msg_changes_sidebar(&msg);
        self.run_page_msg(tab, msg);
        if changes_sidebar {
            // The sidebar is a separate WebView and only sees tab changes through pushed state.
            // (Identical states are dropped inside push_state.)
            self.push_state();
        }
    }

    fn run_page_msg(&mut self, tab: &str, msg: PageMsg) {
        match msg {
            // Internal messages come from native code only (empty tab id). A page always has its
            // own non-empty id baked in, so it cannot forge them. The arms below rely on this.
            PageMsg::Relayout => {
                if tab.is_empty() {
                    self.relayout();
                }
            }
            PageMsg::OpenBackground { u } => {
                if tab.is_empty() && ok_url(&u, PAGE_URL_MAX, false) {
                    if let Err(e) = self.open_background_tab(&u) {
                        log::error!("{e:#}");
                    }
                }
            }
            PageMsg::CtxOpen {
                tab: menu_tab,
                items,
                x,
                y,
                u,
            } => {
                if tab.is_empty() {
                    self.on_context_menu_open(&menu_tab, &items, x, y, &u);
                }
            }
            PageMsg::CtxPick { n, id, c, l } => {
                if !tab.is_empty() {
                    self.on_context_menu_pick(tab, &n, id, &c, &l);
                }
            }
            PageMsg::Capture {
                n,
                x,
                y,
                w,
                h,
                d,
                s,
                f,
                dst,
                pad,
            } => {
                set_capture_stamp(&s);
                let region = (w > 0.0 && h > 0.0).then_some(capture::Region { x, y, w, h, dpr: d });
                self.on_page_capture(tab, &n, region, capture::Options::from_page(&f, &dst, pad));
            }
            PageMsg::Problems { c } => self.on_page_problems(tab, c),
            PageMsg::Meta { u } => self.on_page_meta(tab, u),
            PageMsg::Favicon { f } => self.on_page_favicon(tab, f),
            PageMsg::Fullscreen { active } => self.handle_fullscreen(tab, active),
            PageMsg::PwForm => self.on_page_password_form(tab),
            PageMsg::PwSubmit { u, p } => self.on_page_password_submit(tab, u, p),
            PageMsg::Vid => self.on_page_video(tab),
            PageMsg::Live { on } => self.on_page_live(tab, on),
            PageMsg::Snap { hold, u, y, f } => self.on_page_snap(tab, hold, u, y, f),
            PageMsg::Pip { active } => self.on_page_pip(tab, active),
            PageMsg::BoostZap { s } => {
                if !tab.is_empty() {
                    self.add_zap(tab, s);
                }
            }
            PageMsg::BoostRun => {
                if !tab.is_empty() {
                    self.run_boost_js(tab);
                }
            }
            PageMsg::Media {
                on,
                playing,
                title,
                artist,
            } => self.on_page_media(tab, on, playing, title, artist),
            PageMsg::PeekClose => {
                if self.visible.as_deref() == Some(tab) {
                    self.close_peek();
                }
            }
            PageMsg::Peek { u } => self.peek_from_page(tab, &u),
            PageMsg::Focus => self.on_page_focus(tab),
            PageMsg::StoreInstall => self.on_store_install(tab),
        }
    }

    /// The visible page asked to peek at a link. If peeking fails, the link opens as a tab.
    fn peek_from_page(&mut self, tab: &str, u: &str) {
        let from_visible = self.visible.as_deref() == Some(tab);
        if from_visible && ok_url(u, PAGE_URL_MAX, false) {
            if let Err(error) = self.open_peek(u) {
                log::warn!("peek failed: {error:#}");
                let _ = self.new_tab(u);
            }
        }
    }

    /// The page's problem count (console errors, failed requests); 0 on a fresh load.
    pub(super) fn on_page_problems(&mut self, tab: &str, count: u32) {
        if tab.is_empty() || !self.tabs.iter().any(|t| t.id == tab) {
            return;
        }
        match count.min(PROBLEM_COUNT_MAX) {
            0 => self.tab_errors.remove(tab),
            n => self.tab_errors.insert(tab.to_string(), n),
        };
    }

    /// Whether a page's reported address is on the origin its WebView really shows. The sidebar,
    /// history, saved logins and site settings go by that address, so a page may change its path
    /// (`pushState`) but never its site.
    fn reported_url_is_genuine(&self, tab: &str, reported: &str) -> bool {
        let shown = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .and_then(|t| t.webview.as_ref())
            .and_then(|wv| wv.url().ok());
        shown.is_some_and(|shown| same_origin(&shown, reported))
    }

    pub(super) fn on_page_meta(&mut self, tab: &str, u: Option<String>) {
        let mut persist = false;
        let mut sites_dirty = false;
        let mut visit: Option<(String, String)> = None;
        let mut host_changed = false;
        let mut left_page = false;
        let restore = self.p.restore_tabs;
        let u = u.filter(|u| self.reported_url_is_genuine(tab, u));
        if let Some(t) = self.tabs.iter_mut().find(|t| t.id == tab) {
            let mut url_changed = false;
            if let Some(u) = u.filter(|u| ok_url(u, 4096, false)) {
                if self.logged_urls.get(tab).map(String::as_str) != Some(u.as_str()) {
                    visit = Some((t.profile_id.clone(), u.clone()));
                }
                if t.url != u {
                    url_changed = true;
                    // Problems belong to the page; a new address (not just #fragment) is a new page.
                    if u.split('#').next() != t.url.split('#').next() {
                        left_page = true;
                    }
                }
                if let Ok(parsed) = url::Url::parse(&u) {
                    if let Some(h) = parsed.host_str() {
                        let host = h.trim_start_matches("www.").to_string();
                        if t.host != host {
                            host_changed = true;
                            t.favicon = None;
                            t.host = host.clone();
                            let s = self.p.sites.entry(host).or_default();
                            s.count += 1;
                            s.url = format!("{}://{}/", parsed.scheme(), h);
                            sites_dirty = true;
                        }
                    }
                }
                t.url = u;
            }
            if let Some(fv) = &t.favicon {
                if let Some(s) = self.p.sites.get_mut(&t.host) {
                    if s.favicon.as_ref() != Some(fv) {
                        s.favicon = Some(fv.clone());
                        sites_dirty = true;
                    }
                }
            }
            persist = url_changed && (t.kind != Kind::Normal || restore);
        }
        self.p.prune_sites();
        if left_page {
            self.tab_errors.remove(tab);
        }
        if host_changed {
            self.apply_site_zoom(tab);
            self.apply_site_override(tab, true);
        }
        if host_changed && self.visible.as_deref() == Some(tab) && self.device.is_some() {
            self.apply_site_device_size();
            self.relayout();
        }
        if let Some((profile_id, url)) = visit {
            self.record_visit(tab, profile_id, url);
        }
        if sites_dirty {
            self.sugg_cache.replace(None);
        }
        if persist {
            self.save();
        }
        if self.visible.as_deref() == Some(tab) {
            self.sync_scrollbar();
        }
    }

    /// The page's favicon changed.
    pub(super) fn on_page_favicon(&mut self, tab: &str, f: Option<String>) {
        let mut persist = false;
        let mut sites_dirty = false;
        let restore = self.p.restore_tabs;
        if let Some(t) = self.tabs.iter_mut().find(|t| t.id == tab) {
            if update_favicon(&mut t.favicon, f) {
                if let Some(s) = self.p.sites.get_mut(&t.host) {
                    s.favicon = t.favicon.clone();
                    sites_dirty = true;
                }
                persist = t.kind != Kind::Normal || restore;
            }
        }
        if sites_dirty {
            self.sugg_cache.replace(None);
        }
        if persist {
            self.save();
        }
    }

    /// Ctrl+H: opens or closes the history view in the sidebar.
    pub(super) fn toggle_history_view(&self, tab: &str) {
        if tab.is_empty() || self.visible.as_deref() == Some(tab) {
            let _ = self.sidebar.focus();
            let _ = self
                .sidebar
                .evaluate_script("window.__toggleHistory && window.__toggleHistory()");
        }
    }
}
