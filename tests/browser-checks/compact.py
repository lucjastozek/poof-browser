"""Screenshots and checks of the compact (favicon) rail, in both themes, with a realistic sidebar."""
import os, json, sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
FIX = open(os.path.join(HERE, "fixture.js")).read()
SHOTS = os.path.join(HERE, "shots"); os.makedirs(SHOTS, exist_ok=True)
ok = []
def check(c, label):
    ok.append(bool(c)); print(("PASS " if c else "FAIL ") + label)

COLORS = {"mail": "#d64933", "music": "#56c876", "docs": "#6dc5e2", "code": "#8c4dc0", "news": "#fa8334", "shop": "#da4167", "chat": "#23b5d3", "wiki": "#ea9010"}
def favicon_svg(letter, color):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="{color}"/>'
            f'<text x="16" y="22" font-size="16" font-family="sans-serif" text-anchor="middle" fill="#050505">{letter}</text></svg>')

def tab(i, title, host, **kw):
    base = {"id": f"t{i}", "title": title, "url": f"https://{host}/", "favicon": f"https://icons.test/{host.split('.')[0]}.svg",
            "loaded": True, "folder_id": None, "awake": False, "dev": False, "errors": 0, "space_id": "s1", "kind": "normal"}
    base.update(kw); return base

favs = [tab(1, "Gmail", "mail.test", kind="favorite"), tab(2, "YouTube Music", "music.test", kind="favorite")]
pinned = [tab(3, "Docs", "docs.test", kind="pinned"), tab(4, "GitHub", "code.test", kind="pinned", awake=True)]
tabs = [
    tab(5, "Hacker News", "news.test", errors=2),
    tab(6, "Amazon shopping list", "shop.test", loaded=False),
    tab(7, "Team chat", "chat.test"),
    tab(8, "Wikipedia – Compact rails", "wiki.test", folder_id="f1"),
    tab(9, "Docs draft", "docs.test", folder_id="f1"),
]
spaces = [{"id": "s1", "profile_id": "p1", "name": "Home", "icon": "house", "color": "#6dc5e2"},
          {"id": "s2", "profile_id": "p1", "name": "Work", "icon": "briefcase", "color": "#fa8334"},
          {"id": "s3", "profile_id": "p1", "name": "Reading", "icon": "book-2", "color": "#56c876"},
          {"id": "s4", "profile_id": "p1", "name": "Projects", "icon": "code", "color": "#8c4dc0"}]
folders = [{"id": "f1", "name": "Research", "space_id": "s1", "collapsed": False, "pinned": False}]
STATE = dict(favorites=favs, pinned=pinned, tabs=tabs, folders=folders, spaces=spaces, active="t5", welcome=False)

def route_icons(pg):
    def handle(route):
        host = urlparse(route.request.url).path.strip("/").split(".")[0]
        color = COLORS.get(host, "#999")
        route.fulfill(status=200, content_type="image/svg+xml", body=favicon_svg(host[:1].upper(), color))
    pg.route("https://icons.test/**", handle)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    for theme, scheme in [("light", "light"), ("dark", "dark")]:
        ctx = b.new_context(viewport={"width": 1280, "height": 800}, color_scheme=scheme)
        pg = ctx.new_page(); route_icons(pg)
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto("file://" + os.path.join(HERE, "sidebar.html"))
        pg.add_script_tag(content=FIX)
        pg.evaluate("window.__sent=[]")
        pg.evaluate(f"window.__setState(makeState({json.dumps(STATE)}))")
        pg.wait_for_timeout(300)
        # expanded first, for the baseline
        pg.screenshot(path=os.path.join(SHOTS, f"expanded-{theme}.png"))
        pg.evaluate("window.__sent=[]")
        pg.evaluate(f"window.__setState(makeState(Object.assign({json.dumps(STATE)}, {{sidebar_compact:true}})))")
        pg.wait_for_timeout(350)
        check(pg.evaluate("document.body.classList.contains('compact')"), f"{theme}: compact class applied")
        check(pg.locator("#favs .tile").count() == 2, f"{theme}: favorites shown as tiles")
        check(pg.locator("#pane .row").count() >= 5, f"{theme}: tabs shown in the rail")
        vis = pg.evaluate("[...document.querySelectorAll('#pane .row .ttl')].every(e=>getComputedStyle(e).display==='none')")
        check(vis, f"{theme}: titles hidden in the rail")
        names = pg.evaluate("[...document.querySelectorAll('#pane .row')].map(r=>r.getAttribute('aria-label'))")
        check("Hacker News" in names and "Team chat" in names, f"{theme}: rail rows keep their accessible names")
        widths = pg.evaluate("[...document.querySelectorAll('#pane .row, #favs .tile')].map(r=>Math.round(r.getBoundingClientRect().width))")
        check(widths and all(w == 40 for w in widths), f"{theme}: every tile is 40 px wide {sorted(set(widths))}")
        side_w = pg.evaluate("Math.round(document.getElementById('side').getBoundingClientRect().width)")
        check(side_w == 56, f"{theme}: the rail is 56 px wide (got {side_w})")
        pg.screenshot(path=os.path.join(SHOTS, f"compact-{theme}.png"))
        # the active tab is highlighted
        check(pg.locator("#pane .row.on").count() == 1, f"{theme}: active tab is highlighted")
        # clicking a tile still selects its tab
        pg.locator("#pane .row[data-id=t7]").click()
        pg.wait_for_timeout(80)
        check(any(m.get("cmd") == "select_tab" for m in pg.evaluate("window.__sent")), f"{theme}: clicking a rail tile selects it")
        check(not errors, f"{theme}: no page errors {errors}")
        ctx.close()
    b.close()
print(f"{sum(ok)}/{len(ok)} checks passed")
sys.exit(0 if all(ok) else 1)
