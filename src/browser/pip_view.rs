//! The picture-in-picture card. When you leave a tab whose video is playing, that tab's page moves into
//! a small window of its own, kept above other windows, and its video fills the window with the card's
//! controls over it (see `pip/enter.js`). The page keeps playing: its host window is re-parented, nothing
//! is reloaded. When the card ends, the page moves back into the browser. Where the card's window cannot
//! be made, the card stays inside the browser window. There is one card at a time.

use super::*;
use tao::{
    dpi::{LogicalSize, PhysicalPosition},
    event::WindowEvent,
    event_loop::EventLoopWindowTarget,
    window::{ResizeDirection, WindowBuilder, WindowId},
};

/// Where the card sits inside the browser when it is not its own window: `x` and `y` from the page's
/// top-left, in logical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct CardFrame {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// The card's width when it first appears; its height keeps a 16:9 picture.
const CARD_WIDTH: f64 = 340.0;
/// The smallest the card can be made, in logical pixels, so its controls stay usable.
const CARD_MIN_WIDTH: f64 = 180.0;
/// Space kept between the card and the edges of the page or the browser window.
const CARD_MARGIN: f64 = 16.0;
/// A page area smaller than this shows no card inside the browser.
const PAGE_MIN: f64 = 200.0;

/// Keeps a frame inside the page: the card shrinks (keeping its shape) when the page is too small
/// for it, and it moves back in from any edge it went past.
fn fit_frame(f: CardFrame, page_w: f64, page_h: f64) -> CardFrame {
    let max_w = (page_w - 2.0 * CARD_MARGIN).max(CARD_MIN_WIDTH);
    let max_h = (page_h - 2.0 * CARD_MARGIN).max(CARD_MIN_WIDTH * 9.0 / 16.0);
    let k = (max_w / f.w).min(max_h / f.h).min(1.0);
    let (w, h) = (f.w * k, f.h * k);
    CardFrame {
        x: f.x.clamp(0.0, (page_w - w).max(0.0)),
        y: f.y.clamp(0.0, (page_h - h).max(0.0)),
        w,
        h,
    }
}

/// The card's place before anything was moved: the bottom-right corner of the page.
fn default_frame(page_w: f64, page_h: f64) -> CardFrame {
    let w = CARD_WIDTH.min(page_w - 2.0 * CARD_MARGIN);
    let h = w * 9.0 / 16.0;
    CardFrame {
        x: page_w - w - CARD_MARGIN,
        y: page_h - h - CARD_MARGIN,
        w,
        h,
    }
}

impl Browser {
    /// Whether the page of a tab is playing a video right now (the mini player's report).
    pub(super) fn media_playing(&self, id: &str) -> bool {
        self.media.get(id).is_some_and(|m| m.0)
    }

    pub(super) fn pip_webview(&self) -> Option<&WebView> {
        let id = self.pip_card.as_deref()?;
        self.tabs.iter().find(|t| t.id == id)?.webview.as_ref()
    }

    /// Whether an event is for the card's own window.
    pub(crate) fn is_pip_window(&self, id: WindowId) -> bool {
        self.pip_window.as_ref().is_some_and(|w| w.id() == id)
    }

    /// The page asked for picture-in-picture. The video becomes the card. A page that is on screen
    /// gives way: the browser moves to another tab of the same space first, and the card starts from
    /// there.
    pub(super) fn pip_request(&mut self, tab: &str) {
        if self.pip_card.as_deref() == Some(tab) {
            return;
        }
        let Some(page) = self.tabs.iter().find(|t| t.id == tab) else {
            return;
        };
        if page.webview.is_none() {
            log::info!("picture in picture: tab {tab} has no page to show");
            return;
        }
        if self.visible.as_deref() == Some(tab) {
            let space = self.p.current_space.clone();
            let other = self
                .tabs
                .iter()
                .find(|t| {
                    t.id != tab
                        && t.kind == Kind::Normal
                        && t.space_id.as_deref() == Some(space.as_str())
                })
                .map(|t| t.id.clone());
            let Some(other) = other else {
                log::info!("picture in picture: no other tab to show instead of tab {tab}");
                return;
            };
            if let Err(error) = self.activate(&other) {
                log::warn!("picture in picture: could not move to tab {other}: {error:#}");
                return;
            }
        }
        if self.pip_card.as_deref() != Some(tab) {
            self.start_pip(tab);
        }
        self.relayout();
    }

    /// Starts a card for a tab. A card that was on screen before is ended first. The card's window is
    /// made on the event loop (see `open_pip_window`).
    pub(super) fn start_pip(&mut self, id: &str) {
        self.end_pip();
        log::info!("picture in picture: a card for tab {id}");
        self.pip_card = Some(id.to_string());
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        {
            // A page trimmed while it was hidden would draw slowly on screen; the card needs it whole.
            if self.low_mem.remove(id) {
                set_memory_level(wv, false);
            }
        }
        let _ = self.proxy.send_event(UserEvent::PipWindow);
    }

    /// Runs the card's script on the card's page, with the browser's accent for the seek bar.
    fn enter_card_page(&self) {
        if let Some(wv) = self.pip_webview() {
            pip::enter(wv, &self.cur_space().color);
        }
    }

    /// Makes the card's own window (on the event loop, where windows can be made): always on top, with
    /// no frame. The page moves into it and the card's script starts. If the window cannot be made,
    /// the card stays inside the browser.
    #[cfg(windows)]
    pub(crate) fn open_pip_window(&mut self, target: &EventLoopWindowTarget<UserEvent>) {
        use tao::platform::windows::WindowExtWindows;
        if self.pip_card.is_none() || self.pip_window.is_some() {
            return;
        }
        let (w, h) = (CARD_WIDTH, CARD_WIDTH * 9.0 / 16.0);
        let window = match WindowBuilder::new()
            .with_title("Picture in picture")
            .with_decorations(false)
            .with_always_on_top(true)
            .with_resizable(true)
            .with_inner_size(LogicalSize::new(w, h))
            .build(target)
        {
            Ok(window) => window,
            Err(error) => {
                log::warn!("picture in picture: the card's window could not be made, the card stays in the browser: {error:#}");
                self.enter_card_page();
                self.relayout();
                return;
            }
        };
        let scale = window.scale_factor();
        let outer = self.window.outer_size();
        let (ox, oy) = self
            .window
            .outer_position()
            .map(|p| (p.x, p.y))
            .unwrap_or((0, 0));
        let card = window.outer_size();
        let margin = (CARD_MARGIN * scale).round() as i32;
        window.set_outer_position(PhysicalPosition::new(
            ox + outer.width as i32 - card.width as i32 - margin,
            oy + outer.height as i32 - card.height as i32 - margin,
        ));
        let host = window.hwnd();
        if let Some(wv) = self.pip_webview() {
            move_host_to(wv, host);
            if let Err(error) = apply_webview_bounds(wv, rect(0.0, 0.0, w, h), scale) {
                log::warn!("picture in picture: sizing the card's page failed: {error:#}");
            }
            let _ = wv.set_visible(true);
        }
        window.set_visible(true);
        self.pip_window = Some(window);
        self.enter_card_page();
    }

    /// Without windows of its own (other platforms), the card stays inside the browser.
    #[cfg(not(windows))]
    pub(crate) fn open_pip_window(&mut self, _target: &EventLoopWindowTarget<UserEvent>) {
        self.enter_card_page();
        self.relayout();
    }

    /// Events of the card's window. Closing it closes the card and stops the video, as the card's own
    /// close does. Resizing it keeps the page filling it.
    pub(crate) fn on_pip_window_event(&mut self, event: &WindowEvent) {
        match event {
            WindowEvent::CloseRequested => {
                if let Some(id) = self.pip_card.clone() {
                    self.media_close(&id);
                }
            }
            WindowEvent::Resized(size) => {
                let Some(window) = self.pip_window.as_ref() else {
                    return;
                };
                let scale = window.scale_factor();
                let logical = size.to_logical::<f64>(scale);
                if let Some(wv) = self.pip_webview() {
                    let _ = apply_webview_bounds(
                        wv,
                        rect(0.0, 0.0, logical.width, logical.height),
                        scale,
                    );
                }
            }
            _ => {}
        }
    }

    /// The card's drag: the window moves with the pointer, natively, until the button is let go.
    pub(super) fn pip_drag(&self) {
        if let Some(window) = &self.pip_window {
            if let Err(error) = window.drag_window() {
                log::debug!("picture in picture: dragging the card failed: {error:#}");
            }
        }
    }

    /// The card's resize from one of its edges or its corner, natively.
    pub(super) fn pip_resize(&self, edge: &str) {
        let Some(window) = &self.pip_window else {
            return;
        };
        let direction = match edge {
            "east" => ResizeDirection::East,
            "south" => ResizeDirection::South,
            _ => ResizeDirection::SouthEast,
        };
        if let Err(error) = window.drag_resize_window(direction) {
            log::debug!("picture in picture: resizing the card failed: {error:#}");
        }
    }

    /// Moves the page of a tab back into the browser window and drops the card's window. With `hide`,
    /// the tab is then hidden until it is opened.
    fn bring_page_home(&mut self, id: &str, hide: bool) {
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        {
            #[cfg(windows)]
            {
                use tao::platform::windows::WindowExtWindows;
                if self.pip_window.is_some() {
                    move_host_to(wv, self.window.hwnd());
                }
            }
            if hide {
                let _ = wv.set_visible(false);
            }
        }
        self.pip_window = None;
    }

    /// Ends the card: its page goes back to its own look and into the browser, and the tab is hidden
    /// until it is opened.
    pub(super) fn end_pip(&mut self) {
        let Some(id) = self.pip_card.take() else {
            return;
        };
        log::info!("picture in picture: the card for tab {id} ended");
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == id)
            .and_then(|t| t.webview.as_ref())
        {
            pip::exit(wv);
        }
        self.bring_page_home(&id, true);
    }

    /// The card could not show the video alone, so there is no card. The page is not shown as it is:
    /// the tab is kept out of sight (a sliver, not hidden, so the browser does not open its own
    /// picture-in-picture window for it) until the user opens it again.
    pub(super) fn pip_failed(&mut self, tab: &str) {
        if self.pip_card.as_deref() != Some(tab) {
            return;
        }
        log::warn!("picture in picture: the video of tab {tab} cannot be shown alone; no card");
        self.pip_card = None;
        self.bring_page_home(tab, false);
        let scale = self.window.scale_factor();
        let (x, y, _, _) = rect_parts(self.content_rect(), scale);
        if let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .and_then(|t| t.webview.as_ref())
        {
            let _ = apply_webview_bounds(wv, rect(x, y, 1.0, 1.0), scale);
            let _ = wv.set_visible(true);
        }
        self.relayout();
    }

    /// Places a card that is inside the browser, over the page and above the other views. It is hidden
    /// while an overlay or fullscreen covers the page, and while the page area is too small for it. A
    /// card with its own window is placed by that window, so nothing happens here for it.
    pub(super) fn layout_pip(&self, page: Rect, scale: f64) {
        if self.pip_window.is_some() {
            return;
        }
        let Some(wv) = self.pip_webview() else {
            if let Some(id) = self.pip_card.as_deref() {
                // A card whose tab has no page cannot be shown; this should not happen (see maintenance).
                log::warn!("picture in picture: the page of tab {id} is gone");
            }
            return;
        };
        let (px, py, pw, ph) = rect_parts(page, scale);
        if pw < PAGE_MIN || ph < PAGE_MIN {
            log::debug!("picture in picture: the page is too small for the card");
            let _ = wv.set_visible(false);
            return;
        }
        let frame = fit_frame(
            self.pip_frame
                .get()
                .unwrap_or_else(|| default_frame(pw, ph)),
            pw,
            ph,
        );
        self.pip_frame.set(Some(frame));
        let card = rect(px + frame.x, py + frame.y, frame.w, frame.h);
        if let Err(error) = apply_webview_bounds(wv, card, scale) {
            log::warn!("placing the picture-in-picture card failed: {error:#}");
        }
        // No rounded clip: a clipped window can show a protected video's sound with a black picture.
        #[cfg(windows)]
        apply_webview_radius(wv, frame.w, frame.h, scale, false, &[]);
        raise_webview(wv);
        let _ = wv.set_visible(!self.overlay && !self.fullscreen);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_default_card_sits_in_the_bottom_right_corner() {
        let f = default_frame(1000.0, 600.0);
        assert_eq!(f.w, CARD_WIDTH);
        assert_eq!(f.x + f.w + CARD_MARGIN, 1000.0);
        assert_eq!(f.y + f.h + CARD_MARGIN, 600.0);
    }

    #[test]
    fn a_card_dragged_past_an_edge_comes_back_inside_the_page() {
        let f = fit_frame(
            CardFrame {
                x: -50.0,
                y: 900.0,
                w: 340.0,
                h: 191.0,
            },
            800.0,
            600.0,
        );
        assert_eq!(f.x, 0.0);
        assert_eq!(f.y, 600.0 - 191.0);
    }

    #[test]
    fn a_card_in_a_smaller_page_shrinks_keeping_its_shape() {
        let f = fit_frame(
            CardFrame {
                x: 0.0,
                y: 0.0,
                w: 340.0,
                h: 191.25,
            },
            300.0,
            400.0,
        );
        assert!((f.h / f.w - 191.25 / 340.0).abs() < 1e-9);
        assert!(f.w <= 300.0 - 2.0 * CARD_MARGIN + 1e-9);
    }
}
