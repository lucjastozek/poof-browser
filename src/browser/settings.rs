//! Window theme, the page scrollbar and the empty-list tips.

use super::*;

impl Browser {
    /// Colors the native window frame; the UI itself follows `theme` from the pushed state.
    pub(super) fn apply_theme(&self) {
        let t = match self.p.theme.as_str() {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None,
        };
        self.window.set_theme(t);
        self.push_devtools_config();
    }

    pub(super) fn toggle_scrollbar(&mut self) {
        self.scrollbar_visible = !self.scrollbar_visible;
        let js = format!(
            "window.__poofSbVisible&&window.__poofSbVisible({})",
            self.scrollbar_visible
        );
        for t in &self.tabs {
            if let Some(wv) = t.webview.as_ref() {
                let _ = wv.evaluate_script(&js);
            }
        }
    }

    /// Pushes the current space color into the visible page's scrollbar style.
    pub(super) fn sync_scrollbar(&self) {
        let c = &self.cur_space().color;
        if ok_color(c) {
            self.eval_visible(&format!("window.__poofSb&&window.__poofSb('{c}')"));
        }
    }

    /// Brings the empty-list tips back (Settings or the command palette).
    pub(super) fn reset_hints(&mut self) {
        self.p.used_favorites = false;
        self.p.used_pinned = false;
        self.p.tabs_opened = self
            .p
            .tabs_opened
            .clamp(TIP_TABS_OPENED.start, TIP_TABS_OPENED.end - 1);
        self.save();
        self.toast("Tips are back where lists are empty");
    }
}
