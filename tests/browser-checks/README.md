# Browser checks for the sidebar

These scripts render the real sidebar in headless Chromium, with a stubbed `window.ipc`, and check
behaviour and layout. `build_page.py` assembles the page the same way `src/browser/sidebar_page.rs`
does (same files, same order), so the checks run against the code that ships.

Setup, once:

    pip install playwright
    python -m playwright install chromium
    npm install                      # in the project root: provides @mingcute/svg for the icons

Run, from this folder:

    python build_page.py             # writes sidebar.html (run again after any UI change)
    python flow.py                   # the welcome tour, step by step, Settings, every way out (71 checks)
    python palette.py                # the command palette and the empty stage, which replace the start page (44 checks)
    python compact.py                # the favicon rail, light and dark (20 checks)
    python toast_contrast.py         # toast and resume-card text contrast, both themes (AA)
    python extensions.py             # the extensions manager, pins, installing, the Web Store button (69 checks)
    python loading.py                # reload turns into stop while a page loads; busy pinned icons (8 checks)
    python popup_size.py             # the popup of a pinned extension fits its content (6 checks)
    python narrow.py                 # tour layout at narrow window sizes

Screenshots are written to `shots/`. If the icon package lives somewhere else, set `MINGCUTE_SVG`
to its path before running `build_page.py`; by default it is read from the project's node_modules.
