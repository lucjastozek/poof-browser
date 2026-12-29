"""Checks the welcome tour at narrow window sizes: no horizontal overflow, no page errors."""
import os, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = open(os.path.join(HERE, "fixture.js")).read()
SHOTS = os.path.join(HERE, "shots"); os.makedirs(SHOTS, exist_ok=True)
ok = []
def check(c, label):
    ok.append(bool(c)); print(("PASS " if c else "FAIL ") + label)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    for w, h in [(860, 600), (680, 560)]:
        pg = b.new_page(viewport={"width": w, "height": h})
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto("file://" + os.path.join(HERE, "sidebar.html")); pg.add_script_tag(content=FIX)
        pg.evaluate("window.__setState(makeState())"); pg.wait_for_timeout(120)
        pg.locator(".tour-next").click(); pg.wait_for_timeout(120)
        pg.locator(".tour-theme").first.wait_for()
        pg.screenshot(path=os.path.join(SHOTS, f"narrow-{w}-look.png"))
        for _ in range(3):  # look -> search -> import -> spaces
            pg.locator(".tour-next").click(); pg.wait_for_timeout(120)
        over = pg.evaluate("(()=>{const b=document.querySelector('.tour-body');return b.scrollWidth-b.clientWidth})()")
        check(over <= 0, f"{w}x{h}: spaces step has no horizontal overflow (got {over} px)")
        check(not errors, f"{w}x{h}: no page errors {errors}")
        pg.screenshot(path=os.path.join(SHOTS, f"narrow-{w}-spaces.png"))
        pg.close()
    b.close()
print(f"{sum(ok)}/{len(ok)} checks passed")
sys.exit(0 if all(ok) else 1)
