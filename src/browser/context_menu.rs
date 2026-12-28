//! The page's right-click menu (Windows only). The request is held back, and the entries are shown
//! in `js/context-menu.js`. A pick comes back as a WebView2 command id, or a negative id for the
//! entries added here. The page is untrusted: its answer counts only with the menu's one-time token
//! and for the tab the menu belongs to.

use super::*;

/// Ids of the entries added here. WebView2's own command ids are positive.
pub(super) const OPEN_LINK: i32 = -1;
pub(super) const OPEN_IMAGE: i32 = -2;
pub(super) const COPY_LINK: i32 = -3;
pub(super) const SEARCH: i32 = -4;
/// A "Copy as" entry: the page sends the text to copy (selector, locator, cURL, ...).
pub(super) const COPY_AS: i32 = -5;
/// Longest text accepted for "Copy as".
const COPY_AS_MAX: usize = 4000;

/// What the pick asks native code to do beyond WebView2's own commands.
pub(super) struct Picked {
    pub action: i32,
    pub link: String,
    pub image: String,
    pub text: String,
}

/// Longest address accepted for the entries below (same bound as every tab URL).
const URL_MAX: usize = 4096;

#[cfg(windows)]
mod imp;

#[cfg(windows)]
pub(super) use imp::{arm, cancel, finish, watch_context_menu};

#[cfg(not(windows))]
pub(super) fn watch_context_menu(_: &WebView, _: &EventLoopProxy<UserEvent>, _: &str) {}
#[cfg(not(windows))]
pub(super) fn arm(_: &str, _: &str) -> bool {
    false
}
#[cfg(not(windows))]
pub(super) fn cancel() {}
#[cfg(not(windows))]
pub(super) fn finish(_: &str, _: &str, _: i32) -> Option<Picked> {
    None
}

impl Browser {
    /// Native code listed a menu for `tab`: show it in that page (internal message, empty tab id).
    pub(super) fn on_context_menu_open(
        &mut self,
        tab: &str,
        items: &Value,
        x: f64,
        y: f64,
        target: &str,
    ) {
        let token = uuid::Uuid::new_v4().simple().to_string();
        let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .and_then(|t| t.webview.as_ref())
        else {
            context_menu::cancel();
            return;
        };
        if !context_menu::arm(tab, &token) {
            return;
        }
        let accent = self.cur_space().color.clone();
        let accent = if ok_color(&accent) {
            accent
        } else {
            "#6dc5e2".into()
        };
        let theme = match self.p.theme.as_str() {
            "light" => "light",
            "dark" => "dark",
            _ => "system",
        };
        let target = if ok_url(target, URL_MAX, false) {
            target
        } else {
            ""
        };
        let script = CONTEXT_MENU_JS
            .replace("__LOCATORS__", LOCATORS_JS.trim_end().trim_end_matches(';'))
            .replace(
                "__TARGET__",
                &json!(target).to_string().replace('<', "\\u003c"),
            )
            .replace("__NONCE__", &token)
            .replace("__ACCENT__", &accent)
            .replace("__THEME__", theme)
            .replace("__X__", &format!("{}", x.round() as i64))
            .replace("__Y__", &format!("{}", y.round() as i64))
            // Last, so nothing inside the list can be mistaken for a placeholder. `<` is escaped so
            // a label can never close the script.
            .replace("__ITEMS__", &items.to_string().replace('<', "\\u003c"));
        if wv.evaluate_script(&script).is_err() {
            context_menu::cancel();
        }
    }

    /// The page answered. UNTRUSTED: `finish` checks tab and token.
    pub(super) fn on_context_menu_pick(
        &mut self,
        tab: &str,
        token: &str,
        id: i32,
        copy: &str,
        label: &str,
    ) {
        let Some(pick) = context_menu::finish(tab, token, id) else {
            return;
        };
        match pick.action {
            context_menu::OPEN_LINK if ok_url(&pick.link, URL_MAX, false) => {
                if let Err(e) = self.open_background_tab(&pick.link) {
                    log::error!("{e:#}");
                }
            }
            context_menu::OPEN_IMAGE if ok_url(&pick.image, URL_MAX, false) => {
                if let Err(e) = self.open_background_tab(&pick.image) {
                    log::error!("{e:#}");
                }
            }
            context_menu::COPY_LINK if ok_url(&pick.link, URL_MAX, false) => {
                let (link, removed) = clean_link::clean_link(&pick.link);
                let message = match removed {
                    0 => "Link copied".to_string(),
                    1 => "Clean link copied, 1 tracker removed".to_string(),
                    n => format!("Clean link copied, {n} trackers removed"),
                };
                let _ = self.sidebar.focus();
                crate::gesture::eval_with_gesture(
                    &self.sidebar,
                    &format!(
                        "window.__copyLink&&window.__copyLink({},{},{})",
                        json!(link),
                        json!(message),
                        json!(tab)
                    ),
                );
            }
            context_menu::COPY_AS if !copy.is_empty() => {
                let text: String = copy
                    .chars()
                    .filter(|c| !c.is_control() || *c == '\n')
                    .take(COPY_AS_MAX)
                    .collect();
                let label: String = label.chars().filter(|c| !c.is_control()).take(40).collect();
                let _ = self.sidebar.focus();
                crate::gesture::eval_with_gesture(
                    &self.sidebar,
                    &format!(
                        "window.__copyLink&&window.__copyLink({},{},{})",
                        json!(text),
                        json!(format!("{label} copied")),
                        json!(tab)
                    ),
                );
            }
            context_menu::SEARCH if !pick.text.trim().is_empty() => {
                let url = normalize(pick.text.trim(), &self.p.search_engine);
                if let Err(e) = self.new_tab(&url) {
                    log::error!("{e:#}");
                }
            }
            _ => {}
        }
    }
}
