//! JavaScript injected into pages and into the DevTools frontend. The sources live in `js/`.

use super::*;

/// Calls a script that holds one function expression; a trailing `;` from a formatter would break the parentheses.
pub(super) fn call_script(function: &str, args: impl std::fmt::Display) -> String {
    let function = function.trim_end().trim_end_matches(';');
    format!("({function})({args})")
}

/// Runs in every page (main frame) before the page scripts; reports live capture so the tab is never slept.
pub(super) const LIVE_JS: &str = include_str!("js/live.js");
pub(super) const SLEEP_GUARD_JS: &str = include_str!("js/sleep-guard.js");

/// The sleep guard, with the snapshot to restore (if any) filled in.
pub(super) fn sleep_guard_script(snap: Option<&SleepSnap>) -> String {
    let json = snap
        .map(|s| json!({ "u": s.url, "y": s.y, "f": s.fields }).to_string())
        .unwrap_or_else(|| "null".into());
    SLEEP_GUARD_JS.replace("__SNAP__", &json)
}

/// Tabs on the local machine (dev servers) are never auto-slept.
pub(super) fn is_dev_url(url: &str) -> bool {
    if let Ok(parsed) = url::Url::parse(url) {
        let is_pdf_viewer = parsed.scheme() == "poofpdf"
            || parsed.host_str() == Some("poofpdf.localhost")
            || (matches!(parsed.scheme(), "http" | "https" | "file")
                && parsed.path().to_ascii_lowercase().ends_with(".pdf"));
        if is_pdf_viewer {
            return false;
        }
    }
    let rest = url.split("://").nth(1).unwrap_or("");
    let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
    let auth = auth.rsplit('@').next().unwrap_or("");
    let host = if let Some(v6) = auth.strip_prefix('[') {
        v6.split(']').next().unwrap_or("")
    } else {
        auth.split(':').next().unwrap_or("")
    }
    .to_ascii_lowercase();
    host == "localhost" || host.ends_with(".localhost") || host == "127.0.0.1" || host == "::1"
}

pub(super) const BOOST_JS: &str = include_str!("js/boost.js");
pub(super) const MEDIA_JS: &str = include_str!("js/media.js");
pub(super) const PEEK_JS: &str = include_str!("js/peek.js");
/// Counts console errors and failed requests for the tab row's red dot.
pub(super) const PROBLEMS_JS: &str = include_str!("js/problems.js");
/// "Copy as" entries of the page right-click menu (cURL, selectors, Playwright, ...).
pub(super) const LOCATORS_JS: &str = include_str!("js/locators.js");
pub(super) const INIT_JS: &str = include_str!("js/init.js");
/// Is the page's focused element something that has its own undo (a field, an editor, a frame)?
pub(super) const EDITING_JS: &str = include_str!("js/editing.js");
/// The page right-click menu, filled in by `context_menu.rs`.
pub(super) const CONTEXT_MENU_JS: &str = include_str!("js/context-menu.js");

/// Two-finger swipe over the page goes back / forward (main frame only).
pub(super) const SWIPE_NAV_JS: &str = include_str!("js/swipe-nav.js");

/// Fullscreen through the site's own player; also exposes `__poofToggleFullscreen`.
pub(super) const FULLSCREEN_JS: &str = include_str!("js/fullscreen.js");

/// Reports login forms and submitted logins to the password manager (top frame only).
pub(super) const PASSWORDS_JS: &str = include_str!("js/passwords.js");

const SCROLLBAR_JS: &str = include_str!("js/scrollbar.js");
const PDF_THEME_JS: &str = include_str!("js/pdf-theme.js");

/// Colours the built-in PDF viewer with the space's accent.
pub(super) fn pdf_theme_script(accent: &str) -> String {
    let accent = if ok_color(accent) { accent } else { "#6dc5e2" };
    PDF_THEME_JS.replace("__ACCENT__", accent)
}

pub(super) fn scrollbar_script(accent: &str, visible: bool) -> String {
    let accent = if ok_color(accent) { accent } else { "#6dc5e2" };
    SCROLLBAR_JS
        .replace("__ACCENT__", accent)
        .replace("__VISIBLE__", if visible { "true" } else { "false" })
}

/// Draws the DevTools resize handle and header strip in the sidebar WebView (not the panel page);
/// called with a config object, or null to hide both.
pub(super) const DEVTOOLS_CHROME_JS: &str = include_str!("js/devtools-chrome.js");

/// Toolbar and drag handles around the page in device mode (runs in the sidebar).
pub(super) const DEVICE_CHROME_JS: &str = include_str!("js/device-chrome.js");
pub(super) const SPLIT_CHROME_JS: &str = include_str!("js/split-chrome.js");

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_sources_and_the_internal_viewer_are_not_dev_tabs() {
        assert!(!is_dev_url(
            "http://poofpdf.localhost/?u=file%3A%2F%2F%2Fdoc.pdf"
        ));
        assert!(!is_dev_url(
            "poofpdf://localhost/?u=file%3A%2F%2F%2Fdoc.pdf"
        ));
        assert!(!is_dev_url("http://localhost:3000/document.pdf"));
        assert!(is_dev_url("http://localhost:3000/"));
    }
}
