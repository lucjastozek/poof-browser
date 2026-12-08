//! The page tools menu as a native popover: a small page view placed under the topbar's tools button, over the
//! window, the way the extension popup is. The page is never hidden or captured for it, so opening the menu does
//! not blank the screen. The sidebar owns what the rows do (`ui/scripts/views/tools-popover.js`): this module shows
//! the rows it is sent, reports the one picked, and closes.

use super::*;
use crate::events::UserEvent;

/// Space between the menu and the edge of its view, in window pixels. The view is the menu plus this much on every
/// side, because a view cannot draw past its own edge and the menu's opening spring overshoots it. The menu page's CSS
/// uses the same figure as its body padding (`ui/styles/views/tools-popover.css`).
const POPOVER_PAD: f64 = 14.0;
/// Space between the tools button and the menu, in window pixels.
const POPOVER_GAP: f64 = 6.0;
/// The menu's size before its page has reported it, in window pixels.
const PROVISIONAL_MENU: [f64; 2] = [220.0, 200.0];

const POPOVER_PAGE: &str = include_str!("../../ui/tools-popover.html");
const POPOVER_STYLES: &[&str] = &[
    include_str!("../../ui/styles/foundation/theme.css"),
    include_str!("../../ui/styles/foundation/base.css"),
    // The keycap style of the shortcut hints (`kbd`) comes from here, as it does in the sidebar.
    include_str!("../../ui/styles/foundation/components.css"),
    include_str!("../../ui/styles/views/float-menu.css"),
    include_str!("../../ui/styles/views/tools-popover.css"),
];
const POPOVER_SCRIPTS: &[&str] = &[
    include_str!("../../ui/scripts/core/menu-keys.js"),
    // `applyColor`: sets the space colour the menu is tinted with, as the sidebar does.
    include_str!("../../ui/scripts/core/colors.js"),
    include_str!("../../ui/scripts/popover/tools-page.js"),
];

/// What the menu page sends back.
#[derive(Debug, PartialEq)]
pub(super) enum PopoverMsg {
    /// The row at this index was picked (separators count).
    Pick(usize),
    /// Escape or Tab: the menu closes.
    Close,
    /// The menu's own size in window pixels, once its page has laid it out.
    Size([f64; 2]),
}

/// The open menu, as its own view. Dropping it closes the view.
pub(super) struct ToolsPopover {
    view: WebView,
    /// The tools button's bottom-right corner in window pixels: the menu lines up with it.
    anchor: [f64; 2],
    /// The menu's size as its page laid it out; None until the page has reported it.
    size: Option<[f64; 2]>,
}

/// Reads a message from the menu page. Anything it does not recognise, or a size that is not a real size, is None.
pub(super) fn parse_popover_msg(body: &str) -> Option<PopoverMsg> {
    let msg: Value = serde_json::from_str(body).ok()?;
    match msg["t"].as_str()? {
        "pick" => Some(PopoverMsg::Pick(usize::try_from(msg["i"].as_u64()?).ok()?)),
        "close" => Some(PopoverMsg::Close),
        "popover_size" => {
            let (w, h) = (msg["w"].as_f64()?, msg["h"].as_f64()?);
            let valid = w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0;
            valid.then_some(PopoverMsg::Size([w, h]))
        }
        _ => None,
    }
}

/// Keeps `value` between `low` and `high`. Unlike `clamp`, an empty range does not panic: `low` wins.
fn keep(value: f64, low: f64, high: f64) -> f64 {
    value.min(high).max(low)
}

/// The view's box `[x, y, w, h]` in window pixels for a menu of `menu` pixels under a button whose bottom-right
/// corner is `anchor`: the menu's right edge lines up with the button, and both stay inside a window of `window`.
pub(super) fn popover_box(window: [f64; 2], anchor: [f64; 2], menu: [f64; 2]) -> [f64; 4] {
    let [window_w, window_h] = window;
    let [anchor_x, anchor_y] = anchor;
    let menu_w = menu[0].min(window_w - 2.0 * POPOVER_PAD).max(1.0);
    let menu_h = menu[1].min(window_h - 2.0 * POPOVER_PAD).max(1.0);
    let x = keep(
        anchor_x - menu_w,
        POPOVER_PAD,
        window_w - POPOVER_PAD - menu_w,
    );
    let y = keep(
        anchor_y + POPOVER_GAP,
        POPOVER_PAD,
        window_h - POPOVER_PAD - menu_h,
    );
    [
        x - POPOVER_PAD,
        y - POPOVER_PAD,
        menu_w + 2.0 * POPOVER_PAD,
        menu_h + 2.0 * POPOVER_PAD,
    ]
}

/// The menu page as one document: its styles and scripts inlined, and the rows, theme and space colour it opens
/// with. The rows are JSON with `<` escaped, so nothing in them can end the script early. A space colour that is
/// not a plain `#rrggbb` is left out, and the page keeps its default accent.
fn popover_html(items: &Value, theme: &str, space: &str) -> String {
    let space = ok_color(space).then_some(space);
    let init = json!({ "items": items, "theme": theme, "space": space })
        .to_string()
        .replace('<', "\\u003c");
    let styles = format!("<style>{}</style>", POPOVER_STYLES.concat());
    let scripts = format!(
        "<script>window.__toolsInit = {init};</script>{}",
        POPOVER_SCRIPTS
            .iter()
            .map(|script| format!("<script>{script}</script>"))
            .collect::<String>()
    );
    POPOVER_PAGE
        .replace("/*STYLES*/", &styles)
        .replace("/*SCRIPTS*/", &scripts)
}

impl Browser {
    /// Opens the page tools menu with the rows `items` (see the sidebar's `toolRowsForPopover`) under the tools
    /// button, whose bottom-right corner is (`right`, `bottom`) in CSS pixels. Opening one replaces the other. If
    /// the view cannot be made, the sidebar is told, and shows the same rows in its own float menu instead.
    pub(super) fn open_tools_popover(&mut self, items: Value, right: f64, bottom: f64) {
        self.tools_popover = None;
        if !(right.is_finite() && bottom.is_finite()) {
            self.tools_popover_failed();
            return;
        }
        let zoom = self.ui_zoom();
        let html = popover_html(&items, &self.p.theme, &self.cur_space().color);
        match self.build_tools_popover(&html, [right * zoom, bottom * zoom]) {
            Ok(popover) => self.tools_popover = Some(popover),
            Err(error) => {
                log::warn!("opening the page tools menu failed: {error:#}");
                self.tools_popover_failed();
            }
        }
    }

    /// Builds the menu's view. It starts hidden and is shown once its page reports the menu's size, so no empty
    /// view reaches the screen.
    fn build_tools_popover(&mut self, html: &str, anchor: [f64; 2]) -> Result<ToolsPopover> {
        let (width, height) = logical(&self.window);
        let [x, y, w, h] = popover_box([width, height], anchor, PROVISIONAL_MENU);
        let proxy = self.proxy.clone();
        let builder = WebViewBuilder::new_with_web_context(&mut self.ui_ctx)
            .with_bounds(rect(x, y, w, h))
            .with_visible(false)
            .with_transparent(true)
            .with_devtools(false)
            .with_html(html)
            .with_ipc_handler(move |req| {
                let event = match parse_popover_msg(req.body()) {
                    Some(PopoverMsg::Pick(index)) => UserEvent::ToolsPopoverPick { index },
                    Some(PopoverMsg::Close) => UserEvent::ToolsPopoverClose,
                    Some(PopoverMsg::Size([w, h])) => UserEvent::ToolsPopoverSize { w, h },
                    None => return,
                };
                let _ = proxy.send_event(event);
            });
        #[cfg(windows)]
        let builder = {
            use wry::WebViewBuilderExtWindows;
            builder.with_additional_browser_args(WEBVIEW2_UI_ARGS)
        };
        let view = builder.build_as_child(&self.window)?;
        Ok(ToolsPopover {
            view,
            anchor,
            size: None,
        })
    }

    /// The menu's page reported its size: the view takes it, is shown, and gets the keyboard.
    pub(super) fn on_tools_popover_size(&mut self, w: f64, h: f64) {
        let Some(popover) = self.tools_popover.as_mut() else {
            return;
        };
        popover.size = Some([w, h]);
        self.layout_tools_popover();
        if let Some(popover) = &self.tools_popover {
            let _ = popover.view.set_visible(true);
            let _ = popover.view.focus();
        }
    }

    /// A row was picked. The view closes, and the sidebar runs that row.
    pub(super) fn on_tools_popover_pick(&mut self, index: usize) {
        if self.tools_popover.take().is_none() {
            return;
        }
        self.call_sidebar("__toolsPick", &json!(index));
    }

    /// Closes the menu, if one is open, and tells the sidebar so its button shows it closed.
    pub(super) fn close_tools_popover(&mut self) {
        if self.tools_popover.take().is_some() {
            self.call_sidebar("__toolsPopoverClosed", &Value::Null);
        }
    }

    /// Keeps the open menu under its button after the window changes size.
    pub(super) fn layout_tools_popover(&self) {
        let Some(popover) = &self.tools_popover else {
            return;
        };
        let (width, height) = logical(&self.window);
        let menu = popover.size.unwrap_or(PROVISIONAL_MENU);
        let [x, y, w, h] = popover_box([width, height], popover.anchor, menu);
        let _ = popover.view.set_bounds(rect(x, y, w, h));
    }

    /// The browser could not show the menu as a view. The sidebar shows the same rows in its float menu instead.
    fn tools_popover_failed(&self) {
        self.call_sidebar("__toolsPopoverFailed", &Value::Null);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_menu_page_reports_a_pick_or_a_close_and_nothing_else() {
        assert_eq!(
            parse_popover_msg(r#"{"t":"pick","i":3}"#),
            Some(PopoverMsg::Pick(3))
        );
        assert_eq!(parse_popover_msg(r#"{"t":"pick","i":-1}"#), None);
        assert_eq!(
            parse_popover_msg(r#"{"t":"close"}"#),
            Some(PopoverMsg::Close)
        );
        assert_eq!(parse_popover_msg(r#"{"t":"unknown"}"#), None);
        assert_eq!(parse_popover_msg("not json"), None);
    }

    #[test]
    fn the_menu_size_must_be_a_real_size() {
        assert_eq!(
            parse_popover_msg(r#"{"t":"popover_size","w":220,"h":180}"#),
            Some(PopoverMsg::Size([220.0, 180.0]))
        );
        assert_eq!(
            parse_popover_msg(r#"{"t":"popover_size","w":0,"h":180}"#),
            None
        );
        assert_eq!(parse_popover_msg(r#"{"t":"popover_size","w":220}"#), None);
    }

    #[test]
    fn the_menu_lines_up_under_the_button_with_room_for_its_shadow() {
        let [x, y, w, h] = popover_box([1000.0, 800.0], [900.0, 36.0], [200.0, 300.0]);
        assert_eq!([x, y, w, h], [686.0, 28.0, 228.0, 328.0]);
        assert_eq!(
            x + w - POPOVER_PAD,
            900.0,
            "the menu's right edge is the button's"
        );
        assert!(y + POPOVER_PAD >= 36.0, "the menu starts below the button");
    }

    #[test]
    fn the_menu_stays_inside_the_window() {
        let [x, _, w, _] = popover_box([1000.0, 800.0], [1000.0, 36.0], [200.0, 300.0]);
        assert!(x >= 0.0 && x + w <= 1000.0, "pulled in from the right edge");
    }

    #[test]
    fn a_tiny_window_still_gives_a_usable_box() {
        let [_, _, w, h] = popover_box([10.0, 10.0], [5.0, 5.0], [400.0, 400.0]);
        assert!(w >= 1.0 && h >= 1.0);
    }
}
