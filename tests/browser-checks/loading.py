"""In-between feedback in the sidebar: the reload button that stops a load, and a pinned icon that is busy
while its popup is on its way. The loading line and tab rings are drawn natively (load_bar.rs), not here."""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = open(os.path.join(HERE, "fixture.js")).read()
ok = []
PAGE_ERRORS = []


def check(c, label):
    ok.append(bool(c))
    print(("PASS " if c else "FAIL ") + label)


TAB = {"id": "t1", "title": "Docs", "url": "https://docs.test/", "favicon": None, "loaded": True, "folder_id": None,
       "awake": False, "dev": False, "errors": 0, "space_id": "s1", "kind": "normal", "loading": False}
NO_PAGE = {"welcome": False, "tabs": [], "active": None}
EXT = {"dir": "adblock", "name": "Ad Blocker", "version": "2.1", "icon": None, "description": "Blocks ads.",
       "permissions": [], "enabled": True, "pinned": True,
       "options_url": "chrome-extension://adblock/options.html", "popup_url": "chrome-extension://adblock/popup.html"}


def fresh(b, reduced=False):
    ctx = b.new_context(viewport={"width": 1280, "height": 800},
                        reduced_motion="reduce" if reduced else "no-preference")
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: PAGE_ERRORS.append(str(e)))
    pg.goto("file://" + os.path.join(HERE, "sidebar.html"))
    pg.add_script_tag(content=FIX)
    pg.evaluate("window.__sent = []")
    pg.evaluate("(o) => window.__setState(makeState(o))", NO_PAGE)
    pg.wait_for_timeout(60)
    return ctx, pg


def state(pg, over):
    pg.evaluate("(o) => window.__setState(makeState(o))", over)
    pg.wait_for_timeout(60)


def sent(pg, cmd):
    return [m for m in pg.evaluate("window.__sent") if m.get("cmd") == cmd]


def after_name(pg, sel):
    return pg.evaluate("(s) => getComputedStyle(document.querySelector(s), '::after').animationName", sel)


with sync_playwright() as p:
    b = p.chromium.launch(headless=True)

    # --- reload becomes stop while the page loads, and stops the load
    ctx, pg = fresh(b)
    state(pg, {"welcome": False, "tabs": [TAB], "active": "t1", "loading": False})
    check(pg.locator("#pageNav button[aria-label='Reload']").count() == 1, "reload is reload while nothing loads")
    pg.locator("#pageNav button[aria-label='Reload']").click(); pg.wait_for_timeout(30)
    check(sent(pg, "reload"), "reload sends reload")
    state(pg, {"welcome": False, "tabs": [dict(TAB, loading=True)], "active": "t1", "loading": True})
    check(pg.locator("#pageNav button[aria-label='Stop']").count() == 1, "while loading, the reload button is stop")
    reloads_before = len(sent(pg, "reload"))
    pg.locator("#pageNav button[aria-label='Stop']").click(); pg.wait_for_timeout(30)
    check(sent(pg, "stop_loading") and len(sent(pg, "reload")) == reloads_before, "stop sends stop_loading, not a reload")
    ctx.close()

    # --- a pinned icon is busy from the click until its popup is shown
    ctx, pg = fresh(b)
    state(pg, {"welcome": False, "tabs": [TAB], "active": "t1", "loading": False})
    pg.evaluate("(l) => window.__setExts(l)", [EXT]); pg.wait_for_timeout(40)
    icon = pg.locator("#pinnedExts .pinned-ext").first
    icon.click(); pg.wait_for_timeout(20)
    check("busy" in icon.get_attribute("class"), "a pinned icon is busy from the click")
    pg.evaluate("window.__extPopupReady()"); pg.wait_for_timeout(20)
    check("busy" not in icon.get_attribute("class"), "once its popup is shown, the icon stops being busy")
    icon.click(); pg.wait_for_timeout(20)  # the same icon closes the popup
    pg.evaluate("window.__extPopupClosed()"); pg.wait_for_timeout(20)
    icon.click(); pg.wait_for_timeout(20)
    pg.evaluate("window.__extPopupClosed()"); pg.wait_for_timeout(20)
    check("busy" not in icon.get_attribute("class"), "a popup the browser closed leaves no busy icon behind")
    ctx.close()

    # --- reduced motion: the busy ring on a pinned icon is drawn still
    ctx, pg = fresh(b, reduced=True)
    state(pg, {"welcome": False, "tabs": [TAB], "active": "t1", "loading": False})
    pg.evaluate("(l) => window.__setExts(l)", [EXT]); pg.wait_for_timeout(40)
    pg.locator("#pinnedExts .pinned-ext").first.click(); pg.wait_for_timeout(20)
    check(after_name(pg, "#pinnedExts .pinned-ext.busy") == "none", "reduced motion: the busy ring does not turn")
    ctx.close()

    b.close()

print(f"{sum(ok)}/{len(ok)} checks passed")
if PAGE_ERRORS:
    print("errors:", PAGE_ERRORS[:3])
if not all(ok) or PAGE_ERRORS:
    raise SystemExit(1)
