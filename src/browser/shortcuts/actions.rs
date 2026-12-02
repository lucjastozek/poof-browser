//! The table of bindable actions with their default chords.

/// One bindable action. `label` is empty for hidden aliases that are not user-editable.
pub(super) struct Action {
    pub(super) id: &'static str,
    pub(super) command: &'static str,
    pub(super) label: &'static str,
    pub(super) group: &'static str,
    pub(super) chord: &'static str,
}

pub(super) const fn action(
    id: &'static str,
    command: &'static str,
    label: &'static str,
    group: &'static str,
    chord: &'static str,
) -> Action {
    Action {
        id,
        command,
        label,
        group,
        chord,
    }
}

pub(super) const TABS: &str = "Tabs";
pub(super) const NAV: &str = "Navigation";
pub(super) const VIEWS: &str = "Pages & panels";
pub(super) const LAYOUT: &str = "Spaces & layout";

/// Defaults, in the order they are listed in settings. Hidden aliases come last.
pub(super) const ACTIONS: &[Action] = &[
    action("new_tab", "new_tab", "New tab", TABS, "Ctrl+T"),
    action("close", "close", "Close tab", TABS, "Ctrl+W"),
    action(
        "reopen",
        "reopen",
        "Reopen closed tab",
        TABS,
        "Ctrl+Shift+T",
    ),
    action("tab_next", "tab_next", "Next tab", TABS, "Ctrl+Tab"),
    action(
        "tab_prev",
        "tab_prev",
        "Previous tab",
        TABS,
        "Ctrl+Shift+Tab",
    ),
    action("tab_1", "tab_1", "Go to tab 1", TABS, "Ctrl+1"),
    action("tab_2", "tab_2", "Go to tab 2", TABS, "Ctrl+2"),
    action("tab_3", "tab_3", "Go to tab 3", TABS, "Ctrl+3"),
    action("tab_4", "tab_4", "Go to tab 4", TABS, "Ctrl+4"),
    action("tab_5", "tab_5", "Go to tab 5", TABS, "Ctrl+5"),
    action("tab_6", "tab_6", "Go to tab 6", TABS, "Ctrl+6"),
    action("tab_7", "tab_7", "Go to tab 7", TABS, "Ctrl+7"),
    action("tab_8", "tab_8", "Go to tab 8", TABS, "Ctrl+8"),
    action("tab_last", "tab_last", "Go to last tab", TABS, "Ctrl+9"),
    action("favorite", "favorite", "Add to favorites", TABS, "Ctrl+D"),
    action("focus_url", "focus_url", "Address bar", NAV, "Ctrl+L"),
    action("back", "back", "Back", NAV, "Alt+Left"),
    action("forward", "forward", "Forward", NAV, "Alt+Right"),
    action("reload", "reload", "Reload", NAV, "Ctrl+R"),
    action("print", "print", "Print", NAV, "Ctrl+P"),
    action(
        "copy_clean_link",
        "copy_clean_link",
        "Copy clean link",
        NAV,
        "Ctrl+Shift+C",
    ),
    action("capture", "capture", "Capture page", VIEWS, "Ctrl+Shift+S"),
    action("history", "history", "History", VIEWS, "Ctrl+H"),
    action("downloads", "downloads", "Downloads", VIEWS, "Ctrl+J"),
    action(
        "devtools_toggle",
        "devtools_toggle",
        "Developer tools",
        VIEWS,
        "F12",
    ),
    action("reading_view", "reading_view", "Reading view", VIEWS, "F9"),
    action(
        "device_mode",
        "device_mode",
        "Device mode",
        VIEWS,
        "Ctrl+Shift+M",
    ),
    action(
        "dev_layout_tools",
        "dev_layout_tools",
        "Page + DevTools layout",
        VIEWS,
        "Ctrl+Shift+D",
    ),
    action(
        "dev_layout_widths",
        "dev_layout_widths",
        "Page at two widths",
        VIEWS,
        "Ctrl+Shift+U",
    ),
    action(
        "toggle_scrollbar",
        "toggle_scrollbar",
        "Toggle scrollbar",
        VIEWS,
        "Ctrl+S",
    ),
    action(
        "space_prev",
        "space_prev",
        "Previous space",
        LAYOUT,
        "Ctrl+Alt+Left",
    ),
    action(
        "space_next",
        "space_next",
        "Next space",
        LAYOUT,
        "Ctrl+Alt+Right",
    ),
    action(
        "split_toggle",
        "split_toggle",
        "Split view",
        LAYOUT,
        "Ctrl+Shift+E",
    ),
    action(
        "split_orient",
        "split_orient",
        "Split orientation",
        LAYOUT,
        "Ctrl+Shift+O",
    ),
    // Chrome-compatible extra chords; used only while nothing else owns them.
    action("reload_alt", "reload", "", "", "Ctrl+Shift+R"),
    action("devtools_alt", "devtools_toggle", "", "", "Ctrl+Shift+I"),
];

/// Chords a page or the system needs: clipboard and undo keys, closing a window.
pub(super) const RESERVED: &[&str] = &[
    "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Alt+F4",
];
