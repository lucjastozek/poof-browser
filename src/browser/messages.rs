//! Messages the browser receives: commands from the sidebar and reports from pages.

use super::*;

mod page_msg;
pub(in crate::browser) use page_msg::PageMsg;

/// A source address with its line and column (1-based; 0 = unknown).
#[derive(Deserialize)]
pub(super) struct EditorTarget {
    pub(super) u: String,
    #[serde(default)]
    pub(super) l: u32,
    #[serde(default)]
    pub(super) c: u32,
}

/// A space the user asked to create, optionally together with a brand-new profile.
#[derive(Deserialize)]
pub(super) struct NewSpace {
    pub(super) name: String,
    pub(super) icon: String,
    pub(super) color: String,
    #[serde(default)]
    pub(super) profile_id: Option<String>,
    #[serde(default)]
    pub(super) new_profile: Option<String>,
}

/// How long a profile keeps tabs, cookies, cache and history (0 = keep / off, see the UI).
#[derive(Deserialize)]
pub(super) struct CleanupHours {
    pub(super) tab_retention_hours: u64,
    pub(super) cookie_retention_hours: u64,
    pub(super) cache_retention_hours: u64,
    pub(super) history_retention_hours: u64,
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub(super) enum Cmd {
    Ready {
        /// Local time of day in minutes since midnight (the sidebar knows the time zone).
        #[serde(default)]
        local_min: Option<u16>,
    },
    /// Replaces the space schedule (validated natively).
    SetSchedules {
        rules: Vec<SpaceSchedule>,
    },
    /// "Continue" toast: open that space and wake only the tabs it was last used with.
    ResumeSpace {
        id: String,
    },
    SidebarCollapsed {
        collapsed: bool,
    },
    SidebarCompact {
        compact: bool,
    },
    SidebarWidth {
        width: f64,
        #[serde(default)]
        persist: bool,
    },
    WindowMinimize,
    WindowToggleMaximize,
    WindowDrag,
    WindowClose,
    /// The sidebar is showing a full-area view (new tab bar, dialogs): hide/show the page.
    Overlay {
        open: bool,
        /// Show a picture of the current page behind the view instead of an empty stage.
        #[serde(default)]
        snapshot: bool,
    },
    /// The sidebar painted the page picture: the real page may be hidden now.
    BackdropReady,
    /// The Downloads popover opened, moved or closed. `x`, `y`, `w`, `h` are its box in window
    /// coordinates; the page gets a hole there so the popover shows above the live page.
    DownloadsPanel {
        open: bool,
        #[serde(default)]
        x: f64,
        #[serde(default)]
        y: f64,
        #[serde(default)]
        w: f64,
        #[serde(default)]
        h: f64,
    },
    /// Bind `chord` to the action `id` (`""` removes it); a taken chord moves here.
    SetShortcut {
        id: String,
        chord: String,
    },
    /// Restore one action's default chord.
    ResetShortcut {
        id: String,
    },
    ResetShortcuts,
    /// The settings page started / stopped recording a chord.
    ShortcutCapture {
        active: bool,
    },
    NewTab {
        input: String,
    },
    Navigate {
        input: String,
    },
    SelectTab {
        id: String,
    },
    CloseTab {
        id: String,
    },
    UnloadTab {
        id: String,
    },
    /// Gives a tab its own name; an empty name goes back to the page title.
    RenameTab {
        id: String,
        name: String,
    },
    /// Keeps a tab from being put to sleep automatically, or lets it sleep again.
    SetKeepAwake {
        id: String,
        on: bool,
    },
    ClearTabs,
    /// Restore the latest closed tab, deleted folder or space, or removed favorite or pin.
    Undo,
    /// Bring back the empty-list tips for favorites and pinned tabs.
    ResetHints,
    PinTab {
        id: String,
    },
    UnpinTab {
        id: String,
    },
    FavTab {
        id: String,
    },
    UnfavTab {
        id: String,
    },
    SwitchSpace {
        id: String,
        /// A touchpad swipe keeps the sidebar focused, so the next swipe still reaches it
        /// (wheel events go to the focused WebView, not the one under the pointer).
        #[serde(default)]
        keep_focus: bool,
    },
    /// The sidebar asks for every space's lists so a swipe can show the neighbours.
    SpaceSnapshots,
    /// Gives the keyboard focus back to a page after the sidebar borrowed it (clipboard copy).
    FocusTab {
        id: String,
    },
    CycleSpace {
        dir: i32,
    },
    AddSpace(NewSpace),
    EditSpace {
        id: String,
        name: String,
        icon: String,
        color: String,
    },
    /// Drag & drop: put a tab into the pinned list, the tab list or the favorites at `index`.
    MoveTab {
        id: String,
        to: String,
        index: usize,
    },
    CreateFolder {
        name: String,
    },
    RenameFolder {
        id: String,
        name: String,
    },
    DeleteFolder {
        id: String,
    },
    ToggleFolderCollapsed {
        id: String,
    },
    MoveFolder {
        id: String,
        to: String,
        index: usize,
    },
    MoveTabToFolder {
        id: String,
        folder_id: Option<String>,
        /// Position among the folder's tabs (None = end).
        #[serde(default)]
        index: Option<usize>,
    },
    /// The user answered the update prompt: install now, or later (when the browser closes).
    UpdateAccept,
    UpdateLater,
    /// "Restart now" once an update is downloaded: poof closes, installs and starts again.
    UpdateRestart,
    ListHistory {
        #[serde(default)]
        query: String,
    },
    DeleteHistory {
        id: String,
    },
    ClearHistory,
    SetTheme {
        theme: String,
    },
    SetRestoreTabs {
        on: bool,
    },
    /// Settings > Appearance: interface scale in percent (clamped to 90 to 130).
    SetUiScale {
        percent: u32,
    },
    SetHighContrast {
        on: bool,
    },
    SetReadingPrefs {
        prefs: ReadingPrefs,
    },
    /// Forgets the saved zoom of one site, or of all sites when `host` is missing.
    ClearSiteZoom {
        #[serde(default)]
        host: Option<String>,
    },
    ReadingToggle,
    /// Settings > Developer: throttling, user agent, cookies and storage for one site.
    SetSiteOverride {
        host: String,
        value: SiteOverride,
    },
    SetOverridePresets {
        presets: Vec<OverridePreset>,
    },
    /// Clears cookies, storage and cache of a tab's site (the visible tab when `id` is missing).
    ClearSiteData {
        #[serde(default)]
        id: Option<String>,
    },
    SetDevProject {
        folder: String,
        reload: bool,
        editor: String,
    },
    /// The answer to "dev server found".
    DevOffer {
        accept: bool,
    },
    CreateDevSpace,
    /// Marks an existing space as the Dev space; `None` clears the choice.
    SetDevSpace {
        #[serde(default)]
        id: Option<String>,
    },
    SetAutoPip {
        on: bool,
    },
    SetSearchEngine {
        id: String,
    },
    UpdateProfileCleanup(CleanupHours),
    DeleteSpace {
        id: String,
    },
    /// Adds a link-routing rule, or replaces the one with `id`.
    SaveLinkRule {
        #[serde(default)]
        id: Option<String>,
        matches: RuleMatch,
        pattern: String,
        target: RuleTarget,
    },
    DeleteLinkRule {
        id: String,
    },
    /// `delta` is -1 (earlier) or 1 (later).
    MoveLinkRule {
        id: String,
        delta: i32,
    },
    SetLinkFallback {
        #[serde(default)]
        target: Option<RuleTarget>,
    },
    /// Adds or replaces the boost of `domain`.
    SaveBoost {
        domain: String,
        #[serde(default)]
        enabled: bool,
        #[serde(default)]
        css: String,
        #[serde(default)]
        js: String,
        #[serde(default)]
        zap: Vec<String>,
    },
    DeleteBoost {
        domain: String,
    },
    /// Starts the "click an element to hide it" picker on the visible page.
    StartZap,
    SetMiniWindow {
        on: bool,
    },
    SetPeekLinks {
        on: bool,
    },
    /// The quiet drop tick on or off.
    SetFeedback {
        sound: bool,
    },
    /// Opens the small quick-search window.
    OpenMini,
    /// Play or pause the media of a tab (the mini player).
    MediaToggle {
        id: String,
    },
    /// Stop the media of a tab and take it off the mini player (its close button).
    MediaClose {
        id: String,
    },
    ListExt,
    InstallExt {
        input: String,
    },
    RemoveExt {
        dir: String,
    },
    /// Stops the page that is loading in the visible tab.
    StopLoading,
    /// Opens an extension's popup (a `chrome-extension://` page) under its toolbar button. `right` is the
    /// button's right edge in CSS pixels.
    ExtPopup {
        url: String,
        right: f64,
    },
    /// Closes the extension popup, if one is open.
    ExtPopupClose,
    /// Opens the page tools menu as a native popover under the topbar's tools button. `items` are its rows (see
    /// the sidebar's `toolRowsForPopover`); `right` and `bottom` are the button's edges in CSS pixels.
    ToolsPopover {
        items: serde_json::Value,
        right: f64,
        bottom: f64,
    },
    /// Closes the page tools popover, if one is open.
    ToolsPopoverClose,
    /// Pins or unpins an extension on the toolbar.
    PinExt {
        dir: String,
        on: bool,
    },
    /// Turns an extension on or off. Applies after the next start.
    SetExtEnabled {
        dir: String,
        on: bool,
    },
    Back,
    Forward,
    Reload,
    SwitcherPoll,
    SwitcherCommit,
    SwitcherCancel,
    SwitcherPick {
        id: String,
    },
    SidebarPeek {
        open: bool,
    },
    SplitTab {
        id: String,
        /// The tab that was dropped on; it becomes the other pane. Defaults to the visible tab.
        #[serde(default)]
        target: Option<String>,
        #[serde(default)]
        stacked: bool,
        /// The dragged tab becomes the first (left/top) pane.
        #[serde(default)]
        first: bool,
    },
    SplitClose {
        #[serde(default)]
        id: Option<String>,
    },
    SplitOrientation,
    /// Device mode on or off (toolbar button).
    DeviceToggle,
    /// New emulated page size from the drag handles or a preset; `persist` ends a gesture.
    DeviceSize {
        w: f64,
        h: f64,
        #[serde(default)]
        persist: bool,
    },
    /// One-click developer layout: "tools" or "widths".
    DeviceLayout {
        kind: String,
    },
    /// A framed capture composed by the sidebar, to be saved (base64 PNG).
    CaptureSave {
        png: String,
        #[serde(default)]
        copied: bool,
    },
    SplitRatio {
        ratio: f64,
    },
    ToggleScrollbar,
    /// F pressed while the sidebar has focus: fullscreen (or leave) the active page's player.
    FullscreenToggle,
    /// Escape pressed while the sidebar has focus during page fullscreen.
    FullscreenLeave,
    /// The user answered the "save password?" offer.
    PasswordOfferAccept,
    PasswordOfferDismiss {
        #[serde(default)]
        never: bool,
    },
    /// The Downloads view opened: send the list.
    ListDownloads,
    /// Capture button of the toolbar: area, element or full page of the visible page.
    Capture,
    PauseDownload {
        id: String,
    },
    ResumeDownload {
        id: String,
    },
    /// Cancels a running download.
    CancelDownload {
        id: String,
    },
    /// Starts a native drag of a finished download (the pointer is still down).
    DragDownload {
        id: String,
    },
    /// Writes the chosen categories ("spaces", "favorites", "boosts", "links", "shortcuts",
    /// "schedules") to a .poof file in Downloads.
    ExportBackup {
        categories: Vec<String>,
    },
    /// Reads the text of a backup file and reports what is in it (nothing changes yet).
    PreviewBackup {
        data: String,
    },
    ApplyBackup(backup::ApplyChoices),
    /// Sidebar files: open (in a tab when the browser can show it, else the default app).
    OpenFile {
        id: String,
        #[serde(default)]
        with_app: bool,
    },
    RemoveFile {
        id: String,
    },
    RevealFile {
        id: String,
    },
    MoveFile {
        id: String,
        #[serde(default)]
        folder_id: Option<String>,
    },
    /// Starts a native drag of sidebar files (listed, or all files of a folder).
    DragFiles {
        #[serde(default)]
        ids: Vec<String>,
        #[serde(default)]
        folder_id: Option<String>,
    },
    /// What the sidebar found under a drop: "folder" (id), "space" (id), "pinned", "tabs" or "open".
    DropTarget {
        kind: String,
        #[serde(default)]
        id: Option<String>,
    },
    OpenDownload {
        id: String,
    },
    /// Show the downloaded file in the system file manager.
    ShowDownload {
        id: String,
    },
    /// Remove one finished download from the list (the file stays).
    RemoveDownload {
        id: String,
    },
    ClearDownloads,
    /// The settings view asks whether poof is the default browser.
    DefaultBrowserStatus,
    SetDefaultBrowser,
    /// The welcome tour ended (finished, skipped or closed): it is not shown again.
    WelcomeDone,
    /// The settings view asks for the installed version and the update checker's status.
    UpdateStatus,
    /// The settings view asks for a check against the latest release now.
    CheckUpdates,
    ListPasswords,
    RevealPassword {
        id: String,
    },
    DeletePassword {
        id: String,
    },
    SetSavePasswords {
        on: bool,
    },
    /// A folder whose links come from a feed or a GitHub search.
    CreateLiveFolder {
        name: String,
        source: LiveSource,
        interval_minutes: u32,
    },
    EditLiveFolder {
        id: String,
        name: String,
        source: LiveSource,
        interval_minutes: u32,
    },
    RefreshLiveFolder {
        id: String,
    },
    /// Settings > Import: bring spaces / passwords over from Arc.
    ImportArc {
        spaces: bool,
        passwords: bool,
    },
    /// Settings > Import: bring saved passwords over from Chrome.
    ImportChrome,
    TabDrag {
        active: bool,
    },
    #[serde(rename = "devtools_toggle", alias = "dev_tools_toggle")]
    DevToolsToggle,
    #[serde(rename = "devtools_position", alias = "dev_tools_position")]
    DevToolsPosition {
        position: String,
    },
    #[serde(rename = "devtools_size", alias = "dev_tools_size")]
    DevToolsSize {
        size: f64,
        #[serde(default)]
        persist: bool,
    },
}

#[cfg(test)]
mod tests;
