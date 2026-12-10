//! Messages from web pages. UNTRUSTED: strict parsing, size limits, own-tab only.

use super::*;

impl Browser {
    /// Messages from web pages are untrusted: strict parsing, size limits, own-tab only.
    pub(super) fn handle_page(&mut self, tab: &str, body: &str) {
        if body.len() > 700_000 {
            return;
        }
        let Ok(msg) = serde_json::from_str::<PageMsg>(body) else {
            return;
        };
        match msg {
            // Internal messages come from native code only (empty tab id); a page always has its
            // own non-empty id baked in, so it cannot forge them. Arms below rely on this.
            PageMsg::Relayout => {
                if tab.is_empty() {
                    self.relayout();
                }
                return;
            }
            PageMsg::OpenBackground { u } => {
                if tab.is_empty() && ok_url(&u, 4096, false) {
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
                return;
            }
            PageMsg::CtxPick { n, id, c, l } => {
                if !tab.is_empty() {
                    self.on_context_menu_pick(tab, &n, id, &c, &l);
                }
                return;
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
                if let Ok(mut stamp) = capture::STAMP.lock() {
                    *stamp = s
                        .chars()
                        .filter(|c| c.is_ascii_alphanumeric() || " .-".contains(*c))
                        .take(24)
                        .collect();
                }
                let region = (w > 0.0 && h > 0.0).then_some(capture::Region { x, y, w, h, dpr: d });
                self.on_page_capture(tab, &n, region, capture::Options::from_page(&f, &dst, pad));
                return;
            }
            PageMsg::Problems { c } => self.on_page_problems(tab, c),
            PageMsg::Meta { u } => self.on_page_meta(tab, u),
            PageMsg::Favicon { f } => self.on_page_favicon(tab, f),
            PageMsg::Fullscreen { active } => self.handle_fullscreen(tab, active),
            PageMsg::PwForm => {
                self.on_page_password_form(tab);
                return;
            }
            PageMsg::PwSubmit { u, p } => {
                self.on_page_password_submit(tab, u, p);
                return;
            }
            PageMsg::Vid => {
                self.on_page_video(tab);
                return;
            }
            PageMsg::Live { on } => {
                self.on_page_live(tab, on);
                return;
            }
            PageMsg::Snap { hold, u, y, f } => {
                self.on_page_snap(tab, hold, u, y, f);
                return;
            }
            PageMsg::Pip { active } => {
                self.on_page_pip(tab, active);
                return;
            }
            PageMsg::BoostZap { s } => {
                if !tab.is_empty() {
                    self.add_zap(tab, s);
                }
            }
            PageMsg::BoostRun => {
                if !tab.is_empty() {
                    self.run_boost_js(tab);
                }
                return;
            }
            PageMsg::Media {
                on,
                playing,
                title,
                artist,
            } => {
                self.on_page_media(tab, on, playing, title, artist);
            }
            PageMsg::PipOpen => {
                if self.pip_card.as_deref() == Some(tab) {
                    if let Err(error) = self.activate(tab) {
                        log::warn!("could not return from picture in picture: {error:#}");
                    }
                }
            }
            PageMsg::PipClose => {
                if self.pip_card.as_deref() == Some(tab) {
                    self.media_close(tab);
                }
            }
            PageMsg::PipRequest => self.pip_request(tab),
            PageMsg::PipInfo {
                width,
                height,
                hidden,
                video,
                paused,
            } => {
                log::info!(
                    "picture in picture: tab {tab} shows its video ({video}, paused: {paused}) in a {width:.0}x{height:.0} card; {hidden} page parts hidden; card frame {:?}",
                    self.pip_frame.get()
                );
            }
            PageMsg::PipCheck {
                presented,
                dropped,
                playing,
                visibility,
                ready,
                width,
                height,
            } => {
                log::info!(
                    "picture in picture: tab {tab} after 1.5 s: {presented} new frames, {dropped} dropped, playing: {playing}, page {visibility}, ready state {ready}, card {width:.0}x{height:.0}"
                );
                if playing && presented == 0 && self.pip_card.as_deref() == Some(tab) {
                    log::warn!("picture in picture: the card shows no frames; showing it again");
                    if let Some(wv) = self.pip_webview() {
                        let _ = wv.set_visible(false);
                        let _ = wv.set_visible(true);
                    }
                    self.relayout();
                }
            }
            PageMsg::PipError { message } => {
                log::warn!("picture in picture: the page script failed on tab {tab}: {message}");
                self.pip_failed(tab);
            }
            PageMsg::PipNone { reason, videos } => {
                log::info!("picture in picture: no card for tab {tab}: {reason} ({videos} video elements on the page)");
                self.pip_failed(tab);
            }
            PageMsg::PipDrag => {
                if self.pip_card.as_deref() == Some(tab) {
                    self.pip_drag();
                }
            }
            PageMsg::PipResize { edge } => {
                if self.pip_card.as_deref() == Some(tab) {
                    self.pip_resize(&edge);
                }
            }
            PageMsg::PeekClose => {
                if self.visible.as_deref() == Some(tab) {
                    self.close_peek();
                }
                return;
            }
            PageMsg::Peek { u } => {
                let from_visible = self.visible.as_deref() == Some(tab);
                if from_visible && ok_url(&u, 4096, false) {
                    if let Err(error) = self.open_peek(&u) {
                        log::warn!("peek failed: {error:#}");
                        let _ = self.new_tab(&u);
                    }
                }
                return;
            }
            PageMsg::Focus => self.on_page_focus(tab),
            PageMsg::StoreInstall => self.on_store_install(tab),
        }
        // The sidebar is a separate WebView and only sees tab changes through pushed state.
        // (Identical states are dropped inside push_state.)
        self.push_state();
    }

    /// The page's problem count (console errors, failed requests); 0 on a fresh load.
    pub(super) fn on_page_problems(&mut self, tab: &str, count: u32) {
        if tab.is_empty() || !self.tabs.iter().any(|t| t.id == tab) {
            return;
        }
        match count.min(999) {
            0 => self.tab_errors.remove(tab),
            n => self.tab_errors.insert(tab.to_string(), n),
        };
    }

    /// The page (or WebView2) reported its address: tracks the host, site stats and history.
    /// A page reports its own address, but a page can say anything; the sidebar, history, saved
    /// logins and per-site settings all go by that address. Only an address on the origin the
    /// WebView really shows is believed, so a page can change its path (`pushState`) and nothing
    /// else: it cannot pass itself off as another site.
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
