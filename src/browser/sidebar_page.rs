//! The sidebar UI: assembles its single HTML page from the files under `ui/` and creates its WebView.
//!
//! The order of `STYLES` and `SCRIPTS` matters: scripts share one global scope, and a script may
//! only use names declared by the ones before it.

use super::*;

const PAGE: &str = include_str!("../../ui/sidebar.html");

const STYLES: &[&str] = &[
    include_str!("../../ui/styles/foundation/theme.css"),
    include_str!("../../ui/styles/foundation/base.css"),
    include_str!("../../ui/styles/foundation/components.css"),
    include_str!("../../ui/styles/layout/topbar.css"),
    include_str!("../../ui/styles/layout/sidebar.css"),
    include_str!("../../ui/styles/layout/sidebar-actions.css"),
    include_str!("../../ui/styles/layout/sidebar-pinned.css"),
    include_str!("../../ui/styles/layout/sidebar-feedback.css"),
    include_str!("../../ui/styles/layout/sidebar-files.css"),
    include_str!("../../ui/styles/layout/sidebar-folders.css"),
    include_str!("../../ui/styles/layout/sidebar-context-menu.css"),
    include_str!("../../ui/styles/layout/sidebar-split.css"),
    include_str!("../../ui/styles/layout/sidebar-device.css"),
    include_str!("../../ui/styles/layout/sidebar-swipe.css"),
    include_str!("../../ui/styles/layout/sidebar-password-offer.css"),
    include_str!("../../ui/styles/layout/sidebar-mini-player.css"),
    include_str!("../../ui/styles/layout/sidebar-resume.css"),
    include_str!("../../ui/styles/layout/stage.css"),
    include_str!("../../ui/styles/views/blank-stage.css"),
    include_str!("../../ui/styles/views/command-palette.css"),
    include_str!("../../ui/styles/views/extensions.css"),
    include_str!("../../ui/styles/views/float-menu.css"),
    include_str!("../../ui/styles/views/dialogs.css"),
    include_str!("../../ui/styles/views/settings.css"),
    include_str!("../../ui/styles/views/settings-rows.css"),
    include_str!("../../ui/styles/views/settings-controls.css"),
    include_str!("../../ui/styles/views/settings-inputs.css"),
    include_str!("../../ui/styles/views/settings-pictures.css"),
    include_str!("../../ui/styles/views/icon-picker.css"),
    include_str!("../../ui/styles/views/settings-panels.css"),
    include_str!("../../ui/styles/views/passwords.css"),
    include_str!("../../ui/styles/views/link-routing.css"),
    include_str!("../../ui/styles/views/boosts.css"),
    include_str!("../../ui/styles/views/downloads.css"),
    include_str!("../../ui/styles/views/downloads-panel.css"),
    include_str!("../../ui/styles/views/history.css"),
    include_str!("../../ui/styles/views/welcome.css"),
    include_str!("../../ui/styles/views/welcome-scenes.css"),
    include_str!("../../ui/styles/views/welcome-steps.css"),
    include_str!("../../ui/styles/views/welcome-setup.css"),
    include_str!("../../ui/styles/layout/tab-switcher.css"),
    // Last among the layout styles: the compact rail overrides the rows and the foot above it.
    include_str!("../../ui/styles/layout/sidebar-compact.css"),
];

const SCRIPTS: &[&str] = &[
    // Generated from the `@mingcute/svg` npm package by `tools/icons.rs`.
    include_str!(concat!(env!("OUT_DIR"), "/icons.js")),
    include_str!("../../ui/scripts/core/dom.js"),
    include_str!("../../ui/scripts/core/titlebar.js"),
    include_str!("../../ui/scripts/core/icon-aliases.js"),
    include_str!("../../ui/scripts/core/space-icons.js"),
    include_str!("../../ui/scripts/core/icon-categories.js"),
    include_str!("../../ui/scripts/core/emoji-data.js"),
    include_str!("../../ui/scripts/core/widgets.js"),
    include_str!("../../ui/scripts/core/toast.js"),
    include_str!("../../ui/scripts/core/spring.js"),
    include_str!("../../ui/scripts/core/format.js"),
    include_str!("../../ui/scripts/views/downloads-text.js"),
    include_str!("../../ui/scripts/core/colors.js"),
    include_str!("../../ui/scripts/core/theme.js"),
    include_str!("../../ui/scripts/core/state.js"),
    include_str!("../../ui/scripts/core/favicons.js"),
    include_str!("../../ui/scripts/core/views.js"),
    include_str!("../../ui/scripts/sidebar/chrome.js"),
    include_str!("../../ui/scripts/sidebar/sidebar-resize.js"),
    include_str!("../../ui/scripts/sidebar/folders.js"),
    include_str!("../../ui/scripts/sidebar/live-folders.js"),
    include_str!("../../ui/scripts/sidebar/tab-rename.js"),
    include_str!("../../ui/scripts/sidebar/footer.js"),
    include_str!("../../ui/scripts/sidebar/capture-finish.js"),
    include_str!("../../ui/scripts/sidebar/context-menus.js"),
    include_str!("../../ui/scripts/sidebar/rows.js"),
    include_str!("../../ui/scripts/sidebar/state.js"),
    include_str!("../../ui/scripts/sidebar/address-bar.js"),
    include_str!("../../ui/scripts/sidebar/drag-physics.js"),
    include_str!("../../ui/scripts/sidebar/drag-reorder.js"),
    include_str!("../../ui/scripts/sidebar/split-drag.js"),
    include_str!("../../ui/scripts/sidebar/tab-switcher.js"),
    include_str!("../../ui/scripts/sidebar/edge-peek.js"),
    include_str!("../../ui/scripts/sidebar/space-swipe.js"),
    include_str!("../../ui/scripts/sidebar/shortcuts.js"),
    include_str!("../../ui/scripts/sidebar/offer-cards.js"),
    include_str!("../../ui/scripts/sidebar/password-offer.js"),
    include_str!("../../ui/scripts/sidebar/mini-player.js"),
    include_str!("../../ui/scripts/sidebar/update-offer.js"),
    include_str!("../../ui/scripts/sidebar/dev-offer.js"),
    include_str!("../../ui/scripts/sidebar/files.js"),
    include_str!("../../ui/scripts/sidebar/announce.js"),
    include_str!("../../ui/scripts/sidebar/keyboard-nav.js"),
    include_str!("../../ui/scripts/sidebar/keyboard-reorder.js"),
    include_str!("../../ui/scripts/sidebar/keyboard-menus.js"),
    include_str!("../../ui/scripts/sidebar/keyboard-keys.js"),
    include_str!("../../ui/scripts/sidebar/keyboard-overlays.js"),
    // Before motion.js, so its FLIP pass measures the lists with the hints already in place.
    include_str!("../../ui/scripts/sidebar/empty-states.js"),
    include_str!("../../ui/scripts/sidebar/motion.js"),
    include_str!("../../ui/scripts/sidebar/resume.js"),
    include_str!("../../ui/scripts/sidebar/ready.js"),
    include_str!("../../ui/scripts/core/popular-sites.js"),
    include_str!("../../ui/scripts/views/palette-commands.js"),
    include_str!("../../ui/scripts/views/palette-items.js"),
    include_str!("../../ui/scripts/views/command-palette.js"),
    include_str!("../../ui/scripts/views/blank-stage.js"),
    include_str!("../../ui/scripts/views/dialog.js"),
    include_str!("../../ui/scripts/views/svg-sanitizer.js"),
    include_str!("../../ui/scripts/views/icon-sets.js"),
    include_str!("../../ui/scripts/views/icon-picker.js"),
    include_str!("../../ui/scripts/views/space-color.js"),
    include_str!("../../ui/scripts/views/space-editor.js"),
    include_str!("../../ui/scripts/views/extensions.js"),
    include_str!("../../ui/scripts/views/extensions-view.js"),
    include_str!("../../ui/scripts/core/menu-keys.js"),
    include_str!("../../ui/scripts/views/float-menu.js"),
    include_str!("../../ui/scripts/views/tools-menu.js"),
    include_str!("../../ui/scripts/views/tools-popover.js"),
    include_str!("../../ui/scripts/views/link-routing.js"),
    include_str!("../../ui/scripts/views/boosts.js"),
    include_str!("../../ui/scripts/views/settings.js"),
    include_str!("../../ui/scripts/views/settings-controls.js"),
    include_str!("../../ui/scripts/views/settings-inputs.js"),
    include_str!("../../ui/scripts/views/settings-gesture.js"),
    include_str!("../../ui/scripts/views/settings-general.js"),
    include_str!("../../ui/scripts/views/settings-appearance.js"),
    include_str!("../../ui/scripts/views/settings-data.js"),
    include_str!("../../ui/scripts/views/settings-backup.js"),
    include_str!("../../ui/scripts/views/settings-backup-preview.js"),
    include_str!("../../ui/scripts/views/settings-shortcuts.js"),
    include_str!("../../ui/scripts/views/dev-settings.js"),
    include_str!("../../ui/scripts/views/dev-site-overrides.js"),
    include_str!("../../ui/scripts/views/settings-developer.js"),
    include_str!("../../ui/scripts/views/live-folder.js"),
    include_str!("../../ui/scripts/views/router.js"),
    include_str!("../../ui/scripts/views/history.js"),
    include_str!("../../ui/scripts/views/downloads-rows.js"),
    include_str!("../../ui/scripts/views/downloads.js"),
    include_str!("../../ui/scripts/views/default-browser.js"),
    include_str!("../../ui/scripts/views/update-status.js"),
    include_str!("../../ui/scripts/views/passwords.js"),
    include_str!("../../ui/scripts/core/brand-logos.js"),
    // Last: the tour's constants refer to functions of the files above, and its steps use them.
    include_str!("../../ui/scripts/views/welcome-steps.js"),
    include_str!("../../ui/scripts/views/welcome-setup.js"),
    include_str!("../../ui/scripts/views/welcome-spaces.js"),
    include_str!("../../ui/scripts/views/welcome-search.js"),
    include_str!("../../ui/scripts/views/welcome.js"),
];

/// The complete sidebar document, with all styles and scripts inlined.
pub(super) fn sidebar_html() -> String {
    let styles = format!("<style>{}</style>", STYLES.concat());
    let scripts: String = SCRIPTS
        .iter()
        .map(|script| format!("<script>{script}</script>"))
        .collect();
    PAGE.replace("/*STYLES*/", &styles)
        .replace("/*SCRIPTS*/", &scripts)
        .replace("\r\n", "\n")
}

/// Creates the sidebar WebView. It is our own trusted UI, living in its own data folder.
pub(super) fn create_sidebar(
    window: &Window,
    proxy: &EventLoopProxy<UserEvent>,
    ctx: &mut WebContext,
) -> Result<WebView> {
    let ipc_proxy = proxy.clone();
    let drop_proxy = proxy.clone();
    let builder = WebViewBuilder::new_with_web_context(ctx)
        .with_bounds(full_rect(window))
        .with_devtools(false)
        .with_html(sidebar_html())
        // Files dropped on the sidebar (a download dragged out of the list, or a file from the
        // file manager) open in tabs. Without this the sidebar page itself would navigate to them.
        .with_drag_drop_handler(move |event| open_dropped_files(event, &drop_proxy))
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::Ui(req.into_body()));
        });
    #[cfg(windows)]
    let builder = {
        use wry::WebViewBuilderExtWindows;
        builder.with_additional_browser_args(WEBVIEW2_UI_ARGS)
    };
    let sidebar = builder.build_as_child(window)?;

    // The sidebar is a separate WebView, so it needs its own native
    // accelerator handler when it owns keyboard focus.
    #[cfg(windows)]
    register_browser_shortcuts(&sidebar, proxy.clone(), String::new());

    Ok(sidebar)
}

/// Most files taken by one drop, so a huge selection cannot flood the tab list or sidebar.
pub(super) const DROP_FILES_MAX: usize = 40;

/// Opens dropped files as tabs (PDFs reach the built-in viewer). Always claims the drop.
fn open_dropped_files(event: wry::DragDropEvent, proxy: &EventLoopProxy<UserEvent>) -> bool {
    match event {
        wry::DragDropEvent::Enter { position, .. } | wry::DragDropEvent::Over { position } => {
            let _ = proxy.send_event(UserEvent::FileDrag {
                pos: Some(position),
            });
        }
        wry::DragDropEvent::Leave => {
            let _ = proxy.send_event(UserEvent::FileDrag { pos: None });
        }
        wry::DragDropEvent::Drop { paths, position } => {
            // The sidebar decides what the drop means (pin to a folder or space, or open).
            let paths = paths.into_iter().take(DROP_FILES_MAX).collect();
            let _ = proxy.send_event(UserEvent::FileDrop {
                paths,
                pos: position,
            });
        }
        _ => {}
    }
    true
}
