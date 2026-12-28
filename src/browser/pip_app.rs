//! Picture-in-picture when the user goes to another app: the visible tab's video keeps playing in a
//! picture-in-picture window while the browser is in the background, and goes back into the page when
//! the browser comes back to the front.

use super::*;

impl Browser {
    /// The browser lost focus. A video the user started in the visible tab moves to picture-in-picture.
    pub(crate) fn on_main_blur(&mut self) {
        if !self.p.auto_pip || platform::main_window_in_front(&self.window) {
            return;
        }
        let Some(id) = self.visible.clone() else {
            return;
        };
        if !self.vid_tabs.contains(&id) {
            return;
        }
        let Some(wv) = self.tab_webview(&id) else {
            return;
        };
        log::info!("picture in picture: the browser went to another app; tab {id} keeps its video");
        pip::on_leave(wv);
        self.pip_for_app = Some(id);
    }

    /// The browser is in front again: a picture-in-picture that `on_main_blur` started goes back into its page.
    pub(crate) fn end_app_pip(&mut self) {
        let Some(id) = self.pip_for_app.take() else {
            return;
        };
        if let Some(wv) = self.tab_webview(&id) {
            pip::on_enter(wv);
        }
    }
}
