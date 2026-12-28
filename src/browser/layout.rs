//! Where everything goes: sidebar, page, DevTools panel and split panes.

use super::*;

impl Browser {
    pub(super) fn sidebar_left(&self) -> f64 {
        if self.p.sidebar_collapsed {
            0.0
        } else if self.p.sidebar_compact {
            SIDEBAR_COMPACT_W * self.ui_zoom()
        } else {
            self.p.sidebar_width * self.ui_zoom()
        }
    }

    /// [x, y, w, h] of the area normally occupied by web content.
    pub(super) fn content_box(&self) -> [f64; 4] {
        let (w, h) = logical(&self.window);
        let left = self.sidebar_left();
        let (inset, topbar) = (self.inset(), self.topbar_h());
        [
            left + inset,
            topbar,
            (w - left - 2.0 * inset).max(1.0),
            (h - topbar - inset).max(1.0),
        ]
    }

    pub(super) fn content_rect(&self) -> Rect {
        if self.fullscreen {
            full_rect(&self.window)
        } else {
            rect_of(self.content_box())
        }
    }

    /// Largest panel size that still leaves a usable page.
    pub(super) fn devtools_limit(&self) -> f64 {
        let [_, _, w, h] = self.content_box();
        let avail = if matches!(self.p.devtools_position.as_str(), "left" | "right") {
            w
        } else {
            h
        };
        (avail - self.inset() - PAGE_MIN).clamp(PANEL_MIN, PANEL_MAX)
    }

    pub(super) fn devtools_size(&self) -> f64 {
        self.p.devtools_size.clamp(PANEL_MIN, self.devtools_limit())
    }

    pub(super) fn layout(&self) -> Layout {
        let mut out = Layout {
            page: self.content_rect(),
            tools: None,
            header: None,
            handle: None,
            other: None,
            split_handle: None,
            device: None,
        };

        if !self.fullscreen && !self.devtools_open {
            if let Some((first, second, handle)) = self.split_rects() {
                let second_focused = self
                    .split
                    .as_ref()
                    .map(|s| self.visible.as_deref() == Some(s.b.as_str()))
                    .unwrap_or(false);
                let (mine, theirs) = if second_focused {
                    (second, first)
                } else {
                    (first, second)
                };
                out.page = rect_of(mine);
                out.other = Some(rect_of(theirs));
                out.split_handle = Some(handle);
                return out;
            }
        }

        if !self.devtools_open || self.fullscreen {
            return self.with_device(out, self.content_box());
        }
        let [x, y, w, h] = self.content_box();

        let size = self.devtools_size();
        let gap = self.inset();
        let (page, panel, handle) = match self.p.devtools_position.as_str() {
            "left" => (
                [x + size + gap, y, w - size - gap, h],
                [x, y, size, h],
                [x + size, y, gap, h],
            ),
            "top" => (
                [x, y + size + gap, w, h - size - gap],
                [x, y, w, size],
                [x, y + size, w, gap],
            ),
            "bottom" => (
                [x, y, w, h - size - gap],
                [x, y + h - size, w, size],
                [x, y + h - size - gap, w, gap],
            ),
            _ => (
                [x, y, w - size - gap, h],
                [x + w - size, y, size, h],
                [x + w - size - gap, y, gap, h],
            ),
        };
        out.page = rect_of(page);
        out.header = Some([panel[0], panel[1], panel[2], HEADER_H]);
        out.tools = Some(rect(
            panel[0],
            panel[1] + HEADER_H,
            panel[2],
            panel[3] - HEADER_H,
        ));
        out.handle = Some(handle);
        self.with_device(out, page)
    }

    pub fn relayout(&self) {
        let (w, h) = logical(&self.window);
        if w < 1.0 || h < 1.0 {
            return; // minimized
        }
        let scale = self.window.scale_factor();
        let _ = self.sidebar.set_bounds(full_rect(&self.window));
        let _ = self.sidebar.set_visible(true);
        self.layout_peek();
        self.layout_ext_popup();
        self.layout_tools_popover();
        self.sync_fullscreen_backdrop();
        let layout = self.layout();
        self.place_page(layout.page, scale);
        self.place_split_view(layout.other, scale);
        self.layout_load_bar(layout.page, scale);
        self.place_devtools(layout.tools, scale);
        self.sync_devtools_chrome(&layout);
        self.sync_split_chrome(&layout);
        self.sync_device_chrome(&layout);
    }

    /// Places the visible page; hidden while an overlay or a tab drag covers it.
    fn place_page(&self, page: Rect, scale: f64) {
        let hide_pages = self.overlay || self.tab_drag;
        if let Some(wv) = self.visible_webview() {
            if let Err(error) = apply_webview_bounds(wv, page, scale) {
                log::warn!("resizing content WebView failed: {error:#}");
            }
            let _ = wv.set_visible(!hide_pages);
            #[cfg(windows)]
            {
                let (px, py, pw, ph) = rect_parts(page, scale);
                apply_webview_radius(
                    wv,
                    pw,
                    ph,
                    scale,
                    !self.fullscreen && !self.devtools_open,
                    &self.page_holes(px, py),
                );
                unsafe {
                    let _ = wv.controller().NotifyParentWindowPositionChanged();
                }
            }
        }
    }

    /// Places the other pane of a split view, or hides its WebView when there is none.
    fn place_split_view(&self, other: Option<Rect>, scale: f64) {
        if let Some(wv) = self
            .split_other_id()
            .and_then(|id| self.tabs.iter().find(|t| t.id == id))
            .and_then(|t| t.webview.as_ref())
        {
            match other {
                Some(r) => {
                    if let Err(error) = apply_webview_bounds(wv, r, scale) {
                        log::warn!("resizing split WebView failed: {error:#}");
                    }
                    #[cfg(windows)]
                    {
                        let (px, py, pw, ph) = rect_parts(r, scale);
                        apply_webview_radius(wv, pw, ph, scale, true, &self.page_holes(px, py));
                        unsafe {
                            let _ = wv.controller().NotifyParentWindowPositionChanged();
                        }
                    }
                    let _ = wv.set_visible(!self.overlay);
                }
                None => {
                    let _ = wv.set_visible(false);
                }
            }
        }
    }

    /// Places the DevTools panel's WebView in its tools area, or hides it.
    fn place_devtools(&self, tools: Option<Rect>, scale: f64) {
        if let Some(devtools) = self.devtools.as_ref() {
            match tools {
                Some(bounds) => {
                    if let Err(error) = apply_webview_bounds(devtools, bounds, scale) {
                        log::warn!("resizing DevTools WebView failed: {error:#}");
                    }
                    #[cfg(windows)]
                    {
                        let size = bounds.size.to_logical::<f64>(scale);
                        apply_webview_radius(devtools, size.width, size.height, scale, true, &[]);
                    }
                    let show = self.devtools_open
                        && !self.overlay
                        && !self.fullscreen
                        && self.devtools_tab.is_some()
                        && self.devtools_tab == self.visible;
                    let _ = devtools.set_visible(show);
                }
                None => {
                    let _ = devtools.set_visible(false);
                }
            }
        }
    }
}
