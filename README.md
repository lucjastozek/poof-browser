# poof

A small web browser with Arc-style spaces. Written in Rust on `tao` and `wry`, using WebView2 on Windows, with a plain HTML/CSS/JS sidebar.

Windows 10 and 11 are the only supported platform for now. Some code is written to be cross-platform, but nothing else is built or tested yet.

## Build and run

1. Install Rust (rustup, MSVC toolchain) and Visual Studio Build Tools with "Desktop development with C++".
2. Install the WebView2 Runtime (already present on Windows 11).
3. Run `cargo run`. For a release build, run `cargo build --release`.

Node.js is only needed to fetch the MingCute icon package (`npm install`), which the build reads from `node_modules`.

## Data

Data lives in `%LOCALAPPDATA%\Poof\`. Each profile has its own WebView2 folder, so cookies, storage and extensions stay separate. An older `ArcRS` folder is moved over on first launch.

On first launch, poof installs AdBlocker Ultimate from the Chrome Web Store. Remove it from the Extensions panel and it won't come back.

## Spaces, tabs and folders

- **Profiles** isolate cookies, storage, cache and extensions. Retention for tabs, cookies, cache and history can be set per profile.
- **Spaces** are named, coloured workspaces inside a profile. Switch between them from the sidebar or with a swipe. Each space has an icon from the built-in set or a sanitised SVG you upload.
- **Favorites** are shared by all spaces in a profile and show as a grid at the top of the sidebar.
- **Pinned** tabs belong to one space and stay across restarts. Drag a tab onto the line under the favorites to pin it, and drag it back below the line to unpin.
- **Normal** tabs are the unpinned list. They're temporary unless "Restore tabs on startup" is on.
- **Folders** group tabs, either pinned or loose. They can be collapsed and reordered.
- **Sleeping tabs**: background tabs left idle too long release their renderer and reload when selected.
- **Split view** puts two tabs side by side or stacked, with a resizable divider.
- **Tab switcher** (Ctrl+Tab) shows a list of tabs and commits on key release.
- **Undo** brings back closed tabs and other recent changes.
- **Reopen** a closed tab with Ctrl+Shift+T.

## Sidebar

- Collapse the sidebar from its top-left control. A collapsed sidebar opens when the pointer reaches the left edge (edge peek).
- Resize by dragging its right edge. A flick to the left collapses it.
- Compact mode shows only icons.
- Rows support drag to reorder, drag into folders, drag to split, and context menus.
- The start page (Ctrl+T) suggests your most visited sites and lets you search open tabs, your sites and the web.

## Pages and panels

- **Address bar** (Ctrl+L) also accepts search terms, which go to the search engine set in settings.
- **History** (Ctrl+H) lists visits; entries can be deleted or the whole history cleared.
- **Downloads** (Ctrl+J) lists downloads with pause, resume, cancel, show and open. Finished files can be dragged into other apps.
- **Capture** (Ctrl+Shift+S) takes a picture of an area, an element or the whole page. System screenshots also appear in Downloads.
- **Reading view** (F9) reformats the page for reading.
- **Print** (Ctrl+P).
- **Picture in picture**: a playing video pops out when you leave its tab, if you turned on auto picture in picture. Only videos you started yourself pop out. A video that was playing when you reloaded its page still counts if the site starts it again within three minutes. After you reopen the browser, the next video in a tab you had played one in before also counts, even if the site starts it on its own.
- **Full screen** follows the site's own player and controls. In the PDF viewer, the full screen button (or F) shows the document one page at a time, from the first page, for presentations. A click, or the arrow keys, go to the next page, and Esc leaves full screen.

## Passwords

Logins are saved encrypted (AES-256-GCM). The key is kept in the operating system's credential store. Poof offers to save a login after you submit one, and you can see, reveal and delete saved logins. Logins can be imported from Chromium-based browsers, and from Arc.

## Extensions

- The puzzle button in the sidebar opens the extension manager. Install by Chrome Web Store link or ID, remove, or browse the store.
- On a Chrome Web Store page, an **Add to poof** button appears in the address bar.
- Limits from WebView2: no toolbar icons, badges or popups, and no automatic updates. Reinstall an extension to update it.

## Boosts

Boosts add CSS, JavaScript, or a hidden element to a site. Pick an element with the zap tool to hide it. Boosts apply before the first paint.

## Live folders

A live folder shows links from an RSS or Atom feed, or from a GitHub search, in place of tabs. It refreshes on its own schedule. Only `http` and `https` links are shown.

## Air Traffic Control

Rules decide which space (or profile) a link from another app opens in. Rules are checked from top to bottom, and you can set a fallback for links that match none.

## Mini window and Peek

- **Mini window**: links from other apps open in a small window, and you get a quick search window in the command bar.
- **Peek**: Alt+click a link to preview it over the page.

Both are off until turned on in settings.

## Developer tools

- **F12** or **Ctrl+Shift+I** opens DevTools docked beside the page. It can be docked left, right, top or bottom, and its width is saved.
- **Elements**: the live DOM tree (edit attributes and text, delete, edit as HTML, force `:hover` and friends), pick an element on the page (**Ctrl+Shift+C**), search by text, selector or XPath, and for the selected element its Styles (switch rules off, edit and add properties), Computed values and box model.
- **Console**: messages from the page with filters, repeat counts and clickable source links; run code in the page (history with up and down, Tab completion, `$0` is the selected element); objects open into their properties.
- **Device mode** resizes the page itself, so media queries and `100vw` behave as on a real screen.
- The one-click developer layouts (in the sidebar's developer space) set up common arrangements.

## Settings

Settings is a tabbed view with these sections:

- **General**: search engine, auto picture in picture, restore tabs, scheduled spaces, default browser, experimental features, feedback sound, and the installed version with the update checker.
- **Appearance**: System, Light or Dark theme, UI scale, high contrast, and reading preferences.
- **Privacy & data**: retention, passwords, and clearing site data.
- **Air Traffic Control**: link rules.
- **Boosts**: per-site boosts.
- **Import & backup**: import from Arc, and export or preview a backup.
- **Shortcuts**: view and change shortcuts.
- **Developer**: DevTools dock and size, and developer options.

## Keyboard shortcuts

Most shortcuts can be changed in Settings > Shortcuts.

| Action            | Shortcut                                                                  |
| ----------------- | ------------------------------------------------------------------------- |
| New tab           | Ctrl+T                                                                    |
| Close tab         | Ctrl+W                                                                    |
| Reopen closed tab | Ctrl+Shift+T                                                              |
| Next tab          | Ctrl+Tab                                                                  |
| Go to tab 1 to 8  | Ctrl+1 to Ctrl+8                                                          |
| Go to last tab    | Ctrl+9                                                                    |
| Add to favorites  | Ctrl+D                                                                    |
| Address bar       | Ctrl+L                                                                    |
| Back / forward    | Alt+Left / Alt+Right                                                      |
| Reload            | Ctrl+R                                                                    |
| Print             | Ctrl+P                                                                    |
| History           | Ctrl+H                                                                    |
| Downloads         | Ctrl+J                                                                    |
| Capture page      | Ctrl+Shift+S                                                              |
| Reading view      | F9                                                                        |
| DevTools          | F12 or Ctrl+Shift+I                                                       |
| Escape            | Close the topmost menu, dialog, switcher or fullscreen, and cancel a drag |

## Updates

Release builds check the project's latest GitHub release at startup and every six hours. If a newer version exists, the sidebar offers it. You can choose to update now, which restarts poof, or later, which installs it when you close the browser. Settings > General shows the installed version and the last check, and has a button to check again.

Installers are checked against the SHA-256 digest published with the release. Installers without a digest are refused. Set `POOF_NO_UPDATE=1` to turn updates off.

## Project layout

- `src/main.rs` builds the window and runs the event loop.
- `src/browser/` holds the browser itself, split by topic: tabs, layout, commands, page messages and so on.
- `src/state/` holds the saved data types and file storage.
- `src/updater/`, `src/passwords/`, `src/extensions/`, `src/import/`, `src/live/` and `src/pip/` hold their named features.
- `ui/` holds the sidebar and views: HTML, CSS and JavaScript with no build step.
- `vendor/wry/` is a patched copy of `wry`. See the comment in `Cargo.toml`.

`CLAUDE.md` describes the product priorities, performance rules and coding conventions.

## Known limits

- Windows only.
- Extensions have no toolbar icons, popups or automatic updates.
