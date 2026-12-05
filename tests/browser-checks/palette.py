"""The command palette and the empty stage: they replace the start page."""
import os, sys, json
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
FIX = open(os.path.join(HERE, "fixture.js")).read()
SHOTS = os.path.join(HERE, "shots"); os.makedirs(SHOTS, exist_ok=True)
ok = []
def check(c, label):
    ok.append(bool(c)); print(("PASS " if c else "FAIL ") + label)

TAB = {"id": "t1", "title": "Docs", "url": "https://docs.test/", "favicon": None, "loaded": True, "folder_id": None,
       "awake": False, "dev": False, "errors": 0, "space_id": "s1", "kind": "normal"}
PAGE = {"welcome": False, "tabs": [TAB], "active": "t1"}
NO_PAGE = {"welcome": False, "tabs": [], "active": None}

def fresh(b):
    pg = b.new_page(viewport={"width": 1280, "height": 800})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto("file://" + os.path.join(HERE, "sidebar.html"))
    pg.add_script_tag(content=FIX)
    pg.evaluate("window.__sent = []")
    return pg, errs

def state(pg, over):
    pg.evaluate("(o) => window.__setState(makeState(o))", over)
    pg.wait_for_timeout(60)

def sent(pg, cmd):
    return [m for m in pg.evaluate("window.__sent") if m.get("cmd") == cmd]

def overlay_msgs(pg):
    return [m for m in pg.evaluate("window.__sent") if m.get("cmd") == "overlay"]

def has(pg, sel):
    """True when an element is on screen (closing a view hides the stage; its DOM stays)."""
    return pg.evaluate("(s) => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }", sel)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    errors = []

    # --- 1. first run with no page: the palette (not a start page), over the empty stage
    pg, e = fresh(b); errors += e
    state(pg, NO_PAGE)
    check(has(pg, ".pal"), "no page at first: the command palette opens")
    check(not has(pg, ".nt") and not has(pg, "#nt-res"), "there is no start page any more")
    check(pg.locator(".pal-row").count() == 0, "the empty palette offers nothing (no suggested pages)")
    check("Type to search" in pg.locator(".pal-empty").text_content(), "the empty palette says what to type")
    check(overlay_msgs(pg)[-1].get("snapshot") is False, "with no page there is nothing to capture")
    pg.screenshot(path=os.path.join(SHOTS, "palette-empty-stage.png"))

    # --- 2. Escape leaves the blank stage, and later state pushes do not bring the palette back
    pg.keyboard.press("Escape"); pg.wait_for_timeout(60)
    check(not has(pg, ".pal") and has(pg, ".blank"), "Escape on an empty stage shows the blank stage")
    check(has(pg, ".blank .mark"), "the blank stage shows the wordmark")
    check(pg.evaluate("document.activeElement.className") != "blank-go", "the blank stage does not take focus from the page")
    state(pg, NO_PAGE); state(pg, NO_PAGE)
    check(not has(pg, ".pal") and has(pg, ".blank"), "a state push with no page keeps the blank stage (no palette)")
    pg.screenshot(path=os.path.join(SHOTS, "blank-stage.png"))

    # --- 3. the blank stage's button, and Ctrl+T, open the palette again
    pg.locator(".blank-go").click(); pg.wait_for_timeout(60)
    check(has(pg, ".pal") and not has(pg, ".blank"), "the blank stage's button opens the palette")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(60)
    pg.evaluate("window.__openNewTab()"); pg.wait_for_timeout(60)
    check(has(pg, ".pal"), "Ctrl+T (window.__openNewTab) opens the palette")
    pg.locator("#newtab").click(); pg.wait_for_timeout(60)
    check(has(pg, ".pal") and pg.locator(".pal").count() == 1, "the New tab row focuses the open palette (no second palette)")
    pg.close()

    # --- 4. with a page showing: the palette floats over a picture of it
    pg, e = fresh(b); errors += e
    state(pg, PAGE)
    check(not has(pg, ".pal") and not has(pg, ".blank"), "a page is showing: no palette, no blank stage")
    pg.evaluate("window.__openNewTab()"); pg.wait_for_timeout(60)
    check(overlay_msgs(pg)[-1].get("snapshot") is True, "the palette asks the browser for a picture of the page")
    # a real 1x1 PNG: the picture has to decode before the stage shows it
    pg.evaluate("window.__pageBackdrop('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')"); pg.wait_for_timeout(200)
    check(pg.evaluate("document.getElementById('stage').classList.contains('has-backdrop')"), "the page picture is shown behind the palette")
    pg.screenshot(path=os.path.join(SHOTS, "palette-over-page.png"))
    pg.keyboard.press("Escape"); pg.wait_for_timeout(60)
    check(not has(pg, ".pal") and not has(pg, ".blank"), "Escape returns to the page (no blank stage while a page is open)")
    check(not pg.evaluate("document.getElementById('stage').classList.contains('has-backdrop')"), "the picture is removed when the palette closes")
    check(overlay_msgs(pg)[-1].get("open") is False, "the browser is told the overlay is closed, so the page shows again")

    # --- 4b. nothing is recommended: only what matches the text, from visited sites and history
    pg2, e = fresh(b); errors += e
    state(pg2, NO_PAGE)
    pg2.keyboard.press("Escape"); pg2.wait_for_timeout(60)
    pg2.locator(".blank-go").click(); pg2.wait_for_timeout(60)
    pg2.locator(".pal-input").fill("zzqq"); pg2.wait_for_timeout(60)
    check(pg2.locator(".pal-group").all_text_contents() == ["Go to"], "text that matches no site or page offers only the search")
    check(pg2.locator(".pal-row").count() == 1, "the only result is the search for the text itself (no pages are added)")
    pg2.locator(".pal-input").fill("tube"); pg2.wait_for_timeout(60)
    check("Visited sites" in pg2.locator(".pal-group").all_text_contents(), "typing matches a visited site (youtube.com)")
    check("youtube.com" in pg2.locator(".pal-row").first.text_content() or "youtube.com" in pg2.locator(".pal-list").text_content(), "the visited site is listed")
    pg2.locator(".pal-input").fill("git"); pg2.wait_for_timeout(60)
    check("github.com" in pg2.locator(".pal-list").text_content(), "typing matches another visited site (github.com)")
    check(pg2.evaluate("(() => { const txt = document.querySelector('.pal-list').textContent; return !txt.includes('YouTube') && !txt.includes('Netflix') && !txt.includes('Reddit'); })()"), "no preset site (YouTube, Netflix, Reddit) appears")
    pg2.evaluate("window.__paletteHistory([{title:'Git guide', url:'https://guides.test/git'}])"); pg2.wait_for_timeout(60)
    check("History" in pg2.locator(".pal-group").all_text_contents(), "history matching the text joins the results")
    check(pg2.evaluate("getComputedStyle(document.querySelector('.pal-row.sel')).boxShadow") == "none", "the selected option has no coloured border")
    pg2.close()

    # --- 5. searching: groups, the first result selected, arrows, history from the browser
    pg.evaluate("window.__openNewTab()"); pg.wait_for_timeout(60)
    pg.locator(".pal-input").fill("docs"); pg.wait_for_timeout(60)
    groups = pg.locator(".pal-group").all_text_contents()
    check("Go to" in groups and "Tabs" in groups, f"results are grouped ({groups})")
    check(pg.locator(".pal-row.sel").count() == 1 and "Go to" in pg.locator(".pal-row.sel").text_content() or "Search for" in pg.locator(".pal-row.sel").text_content(), "the first result is selected when the query changes")
    pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(40)
    sel_id = pg.locator(".pal-row.sel").get_attribute("id")
    check(sel_id == "pal-opt-1", f"ArrowDown moves the selection ({sel_id})")
    pg.evaluate("window.__paletteHistory([{title:'Docs history page', url:'https://old.test/docs'}])"); pg.wait_for_timeout(60)
    check("History" in pg.locator(".pal-group").all_text_contents(), "history from the browser joins the results")
    pg.locator(".pal-input").fill(">"); pg.wait_for_timeout(60)
    check(set(pg.locator(".pal-group").all_text_contents()) == {"Commands"}, "a leading > shows only commands")
    pg.locator(".pal-input").fill("settings"); pg.wait_for_timeout(60)
    # select the Settings command by its title (the first result is "Search for ...", not a command)
    row = pg.evaluate("""() => { const r = [...document.querySelectorAll('.pal-row')].find(x => x.querySelector('.pal-ttl').textContent === 'Settings'); return r && r.id; }""")
    check(row is not None, "the Settings command is listed for 'settings'")
    pg.locator("#" + row).click(); pg.wait_for_timeout(80)
    check(has(pg, ".settings-scrim") and not has(pg, ".pal"), "running a command (here: Settings) opens it and the palette closes")
    pg.close()

    # --- 6. a click on the dimmed area closes the palette; the sidebar's New tab row reopens it
    pg, e = fresh(b); errors += e
    state(pg, PAGE)
    pg.locator("#newtab").click(); pg.wait_for_timeout(60)
    check(has(pg, ".pal"), "the sidebar's New tab row opens the palette over the page")
    pg.mouse.click(330, 700); pg.wait_for_timeout(60)
    check(not has(pg, ".pal"), "a click on the dimmed area closes the palette")
    pg.close()

    # --- 7. nothing in the code still builds the start page
    pg, e = fresh(b); errors += e
    check(pg.evaluate("typeof buildNewTab === 'undefined' && typeof window.__openNew === 'undefined'"), "the start page functions are gone")
    b.close()

print("errors:", errors)
print(f"{sum(ok)}/{len(ok)} checks passed")
sys.exit(0 if all(ok) and not errors else 1)
