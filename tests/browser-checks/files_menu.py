"""Right-clicking a file in the sidebar opens its menu without a page error (the files menu had an undefined helper)."""
import os, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = open(os.path.join(HERE, "fixture.js")).read()
ok = []
def check(c, label):
    ok.append(bool(c)); print(("PASS " if c else "FAIL ") + label)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    pg = b.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto("file://" + os.path.join(HERE, "sidebar.html")); pg.add_script_tag(content=FIX)
    pg.evaluate("""(() => {
      const s = makeState({welcome: false});
      const space = s.spaces[0].id;
      s.files = [{id: 'f1', space_id: space, path: 'C:\\\\docs\\\\report.pdf', name: 'report.pdf', dir: false}];
      window.__setState(s);
    })()""")
    pg.wait_for_timeout(150)
    row = pg.locator("[data-file-id='f1'], .file-row").first
    check(row.count() == 1, "a file row is rendered")
    row.click(button="right")
    pg.wait_for_timeout(100)
    menu_text = pg.evaluate("(() => { const m = document.querySelector('.row-menu, .ctx-menu, [role=menu]'); return m ? m.textContent : ''; })()")
    check("Open" in menu_text, f"file menu opens with an Open item (got {menu_text[:60]!r})")
    check(not errors, f"no page errors {errors}")
    b.close()
print(f"{sum(ok)}/{len(ok)} checks passed")
sys.exit(0 if all(ok) else 1)
