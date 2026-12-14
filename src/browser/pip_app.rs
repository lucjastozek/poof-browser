//! Picture-in-picture when the user goes to another app. While the browser window is in the background,
//! the visible tab's video that the user started keeps playing in picture-in-picture, and it goes back
//! into the page when the browser comes back to the front.

use super::*;

impl Browser {
    /// The browser window lost focus. If the visible tab plays a video the user started, the video moves
    /// to picture-in-picture (`pip::on_leave`, which does nothing when the page has no such video).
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
        let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        else {
            return;
        };
        log::info!("picture in picture: the browser went to another app; tab {id} keeps its video");
        pip::on_leave(wv);
        self.pip_for_app = Some(id);
    }

    /// The browser is in front again. A picture-in-picture that `on_main_blur` started goes back into the page.
    pub(crate) fn end_app_pip(&mut self) {
        let Some(id) = self.pip_for_app.take() else {
            return;
        };
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        {
            pip::on_enter(wv);
        }
    }
}
