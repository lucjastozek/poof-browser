//! The loading line: a thin strip across the top of the page while the visible tab loads, in the space's
//! colour. It is a view of its own, like the tools menu, placed over the page and raised above it, so the
//! page is never moved for it. It shows only while the visible tab loads, and not while an overlay or
//! fullscreen covers the page.

use super::*;

/// The line's thickness in window pixels.
const BAR_H: f64 = 2.0;
/// The web content's corner radius (the page is clipped to it, see `layout.rs`). The strip's view is this
/// tall, so the line's ends follow the same curve as the page's top corners.
const CORNER_R: f64 = 8.0;
/// The colour when the space's own is not a plain hex colour.
const FALLBACK_COLOR: &str = "#888888";

/// The strip's page: a segment that sweeps across the top of a box with the page's top corners, in the
/// colour `--c`. Everything but the segment is transparent.
fn bar_html(color: &str) -> String {
    format!(
        "<!doctype html><html style=\"--c:{color}\"><head><meta charset=\"utf-8\"><style>\
         html,body{{margin:0;height:100%;overflow:hidden;background:transparent}}\
         #c{{position:absolute;left:0;right:0;top:0;bottom:0;overflow:hidden;border-radius:{CORNER_R}px {CORNER_R}px 0 0}}\
         #s{{position:absolute;top:0;height:{BAR_H}px;left:0;width:35%;background:var(--c);\
         transform:translateX(-100%);animation:sweep 1.2s ease-in-out infinite}}\
         @keyframes sweep{{to{{transform:translateX(300%)}}}}\
         @media (prefers-reduced-motion:reduce){{#s{{animation:none;transform:none;width:100%;opacity:.5}}}}\
         </style></head><body><div id=\"c\"><div id=\"s\"></div></div></body></html>"
    )
}

/// A colour the strip can take: a hex colour, as the spaces store theirs. Anything else is the fallback.
fn safe_color(color: &str) -> &str {
    let hex = color.len() >= 4
        && color.len() <= 9
        && color.starts_with('#')
        && color[1..].chars().all(|c| c.is_ascii_hexdigit());
    if hex {
        color
    } else {
        FALLBACK_COLOR
    }
}

/// The strip's view, and the colour it shows (so the page is only asked to change it when that changes).
pub(super) struct LoadBar {
    view: WebView,
    color: RefCell<String>,
    /// Whether the strip is on screen, so the log says when that changes and not on every layout.
    shown: Cell<bool>,
}

impl LoadBar {
    fn set_color(&self, color: &str) {
        let color = safe_color(color);
        if *self.color.borrow() == color {
            return;
        }
        let json = serde_json::to_string(color).unwrap_or_default();
        let _ = self.view.evaluate_script(&format!(
            "document.documentElement.style.setProperty('--c',{json})"
        ));
        *self.color.borrow_mut() = color.to_string();
    }
}

impl Browser {
    /// Whether the visible tab's page is loading now.
    fn visible_loading(&self) -> bool {
        self.visible
            .as_deref()
            .and_then(|id| self.tabs.iter().find(|t| t.id == id))
            .is_some_and(|t| t.loading && t.webview.is_some())
    }

    /// Makes the strip's view the first time a page loads. It needs the browser's web context, so this
    /// is called where the browser can change itself (not from the layout).
    pub(super) fn ensure_load_bar(&mut self) {
        if self.load_bar.is_some() || !self.visible_loading() {
            return;
        }
        let color = safe_color(&self.cur_space().color).to_string();
        let builder = WebViewBuilder::new_with_web_context(&mut self.ui_ctx)
            .with_bounds(rect(0.0, 0.0, 1.0, CORNER_R))
            .with_visible(false)
            .with_transparent(true)
            .with_devtools(false)
            .with_html(bar_html(&color));
        #[cfg(windows)]
        let builder = {
            use wry::WebViewBuilderExtWindows;
            builder.with_additional_browser_args(WEBVIEW2_UI_ARGS)
        };
        match builder.build_as_child(&self.window) {
            Ok(view) => {
                log::info!("loading line: its view is made");
                self.load_bar = Some(LoadBar {
                    view,
                    color: RefCell::new(color),
                    shown: Cell::new(false),
                });
            }
            Err(error) => log::warn!("the loading line could not be made: {error:#}"),
        }
    }

    /// Shows the strip across the top of the page while the visible tab loads, and hides it otherwise.
    /// Called with the page's place in the window (see `relayout`).
    pub(super) fn layout_load_bar(&self, page: Rect, scale: f64) {
        let Some(bar) = self.load_bar.as_ref() else {
            return;
        };
        let show = !(self.overlay || self.fullscreen) && self.visible_loading();
        if bar.shown.replace(show) != show {
            log::info!("loading line: {}", if show { "shown" } else { "hidden" });
        }
        if !show {
            let _ = bar.view.set_visible(false);
            return;
        }
        let (x, y, w, _) = rect_parts(page, scale);
        bar.set_color(&self.cur_space().color);
        if let Err(error) = bar.view.set_bounds(rect(x, y, w, CORNER_R)) {
            log::warn!("loading line: placing it failed: {error:#}");
        }
        let _ = bar.view.set_visible(true);
        raise_webview(&bar.view);
        log::debug!("loading line: at {x},{y}, {w} wide");
    }

    /// Brings the strip in line with the visible tab after its loading state, or the visible tab, changed.
    pub(super) fn refresh_load_bar(&mut self) {
        self.ensure_load_bar();
        let page = self.content_rect();
        let scale = self.window.scale_factor();
        self.layout_load_bar(page, scale);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hex_space_colour_is_used_as_it_is() {
        assert_eq!(safe_color("#e0533d"), "#e0533d");
        assert_eq!(safe_color("#abc"), "#abc");
    }

    #[test]
    fn anything_else_falls_back_to_the_neutral_grey() {
        assert_eq!(safe_color("red"), FALLBACK_COLOR);
        assert_eq!(safe_color("#zzz"), FALLBACK_COLOR);
        assert_eq!(safe_color("#fff\"><script>"), FALLBACK_COLOR);
    }
}
