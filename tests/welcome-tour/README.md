# Welcome tour: browser checks

Renders the real sidebar (the same files and include order as `src/browser/sidebar_page.rs`)
in headless Chromium, with a stubbed `window.ipc`, and walks the tour.

    pip install playwright            # once, then: python -m playwright install chromium
    python tests/welcome-tour/build_page.py     # writes sidebar.html next to the script
    python tests/welcome-tour/flow.py           # 60 checks; screenshots go to shots/
    python tests/welcome-tour/narrow.py         # narrow-window layout

`build_page.py` reads the icons from `node_modules/@mingcute/svg` (run `npm install` in the
project root first). Paths to the package are at the top of that file.
