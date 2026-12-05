import os, json
from playwright.sync_api import sync_playwright
HERE=os.path.dirname(os.path.abspath(__file__))
FIX=open(os.path.join(HERE,"fixture.js")).read()
with sync_playwright() as p:
    b=p.chromium.launch(headless=True)
    for w,h in [(860,600),(680,560)]:
        pg=b.new_page(viewport={"width":w,"height":h})
        errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto("file://"+os.path.join(HERE,"sidebar.html")); pg.add_script_tag(content=FIX)
        pg.evaluate("window.__setState(makeState())"); pg.wait_for_timeout(120)
        pg.locator(".tour-next").click(); pg.wait_for_timeout(120)
        pg.locator(".tour-theme").first.wait_for()
        pg.screenshot(path=f"shots/narrow-{w}-look.png")
        for _ in range(3):  # look -> search -> import -> spaces
            pg.locator(".tour-next").click(); pg.wait_for_timeout(120)
        # horizontal overflow check on the tour body
        over = pg.evaluate("(()=>{const b=document.querySelector('.tour-body');return b.scrollWidth-b.clientWidth})()")
        print(w,h,"spaces step: horizontal overflow px =",over, "errs", errs)
        pg.screenshot(path=f"shots/narrow-{w}-spaces.png")
        pg.close()
    b.close()
