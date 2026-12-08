"""The extension popup reports its content's size (src/browser/js/popup-size.js), so the bubble can fit it."""
import os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SIZE_JS = open(os.path.join(ROOT, "src", "browser", "js", "popup-size.js")).read()
errors = []
passed = 0


def check(ok, what):
    global passed
    if ok:
        passed += 1
        print("PASS", what)
    else:
        errors.append(what)
        print("FAIL", what)


def page(body_html, style=""):
    """A popup-like page, with the browser's ipc stub and the size script, as the browser would load it."""
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{{margin:0;font:13px sans-serif}} {style}</style></head>
    <body>{body_html}</body></html>"""


with sync_playwright() as p:
    b = p.chromium.launch(headless=True)

    def open_popup(html):
        ctx = b.new_context(viewport={"width": 900, "height": 700})
        pg = ctx.new_page()
        pg.add_init_script("window.__sizes = []; window.ipc = { postMessage(m) { window.__sizes.push(JSON.parse(m)); } };")
        pg.add_init_script(SIZE_JS)
        pg.route("https://popup.test/**", lambda r: r.fulfill(status=200, content_type="text/html; charset=utf-8", body=html))
        pg.goto("https://popup.test/popup.html")
        pg.wait_for_timeout(120)
        return ctx, pg

    # A popup whose content is 250 px wide, in a 900 px wide view: it reports its content, not the view.
    ctx, pg = open_popup(page('<div style="width:250px;height:180px;background:#2a5bb8"></div>'))
    sizes = pg.evaluate("window.__sizes")
    check(sizes and sizes[-1]["t"] == "popup_size", "the popup reports its size")
    check(sizes and sizes[-1]["w"] == 250, f"its width is its content's, not the view's ({sizes[-1]['w'] if sizes else None})")
    check(sizes and sizes[-1]["h"] == 180, f"its height is its content's ({sizes[-1]['h'] if sizes else None})")
    ctx.close()

    # A popup whose block fills its width still reports its real width (the content's own right edge).
    ctx, pg = open_popup(page('<div style="width:310px;height:60px;background:#1d3d80"></div><p style="margin:8px 0">text</p>'))
    sizes = pg.evaluate("window.__sizes")
    check(sizes and sizes[-1]["w"] == 310, f"a full-width block reports the content width ({sizes[-1]['w'] if sizes else None})")
    ctx.close()

    # Content that changes is reported again, and the same size is not reported twice.
    ctx, pg = open_popup(page('<div id="box" style="width:200px;height:100px"></div>'))
    count = len(pg.evaluate("window.__sizes"))
    pg.evaluate("document.getElementById('box').style.height = '240px'")
    pg.wait_for_timeout(150)
    sizes = pg.evaluate("window.__sizes")
    check(len(sizes) > count and sizes[-1]["h"] == 240, "a change in the content is reported")
    pg.wait_for_timeout(150)
    check(len(pg.evaluate("window.__sizes")) == len(sizes), "the same size is not reported again")
    ctx.close()
    b.close()

print(f"{passed}/{passed + len(errors)} checks passed")
if errors:
    raise SystemExit(1)
