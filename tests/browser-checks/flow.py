"""Walks the whole tour in Chromium: every step, the choices, and each way out."""
import os, sys, json, base64
from playwright.sync_api import sync_playwright, expect

HERE = os.path.dirname(os.path.abspath(__file__))
FIX = open(os.path.join(HERE, "fixture.js")).read()
SHOTS = os.path.join(HERE, "shots")
os.makedirs(SHOTS, exist_ok=True)
ok = []

def check(cond, label):
    ok.append((bool(cond), label))
    print(("PASS " if cond else "FAIL ") + label)

def sent(pg):
    return pg.evaluate("window.__sent")

def last(pg, cmd):
    return [m for m in sent(pg) if m.get("cmd") == cmd]

def open_tour(pg, over="{}"):
    pg.evaluate(f"window.__setState(makeState({over}))")
    pg.wait_for_timeout(120)

def title(pg):
    return pg.locator(".tour h2").first.text_content()

def shot(pg, name):
    pg.wait_for_timeout(450)
    pg.screenshot(path=os.path.join(SHOTS, name + ".png"))

def next_step(pg):
    pg.locator(".tour-next").click()
    pg.wait_for_timeout(120)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    pg = b.new_page(viewport={"width": 1280, "height": 800})
    errors = []
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    pg.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type in ("error", "warning") else None)
    pg.goto("file://" + os.path.join(HERE, "sidebar.html"))
    pg.add_script_tag(content=FIX)
    pg.evaluate("window.__sent=[]")

    # --- 1. the tour opens instead of the start page, with the sidebar still visible
    open_tour(pg)
    check(pg.locator(".tour").count() == 1, "tour opens on first run")
    # Logos are optional: put one in for Arc and one for Google (as the generator would), leave the rest.
    LOGO = "data:image/svg+xml;base64," + base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#4285f4"/></svg>').decode()
    # The test decides which logos exist: the shipped bundle may have all of them.
    pg.evaluate("(v) => { for (const k of Object.keys(BRAND_LOGOS)) delete BRAND_LOGOS[k]; BRAND_LOGOS.arc = v; BRAND_LOGOS.google = v; }", LOGO)
    check(title(pg) == "Hi, welcome to poof.", "step 1 title")
    check(pg.locator("#nt-res, .nt").count() == 0, "start page is not drawn behind the tour")
    check(pg.locator(".tour-back").is_hidden(), "no Back on the first step")
    shot(pg, "1-hello")

    # --- 2. look and feel: theme and compact sidebar change the real sidebar
    next_step(pg)
    check(title(pg) == "Make it yours", "step 2 title")
    check(pg.locator(".tour-ring").is_visible(), "spotlight is on the sidebar")
    pg.locator(".tour-theme[data-theme=dark]").click()
    check(pg.evaluate("document.documentElement.dataset.theme") == "dark", "dark theme applies at once")
    check(last(pg, "set_theme")[-1]["theme"] == "dark", "dark theme is sent to the browser")
    check(pg.locator(".tour-theme[data-theme=dark]").get_attribute("aria-pressed") == "true", "dark card shows as chosen")
    pg.locator(".tour .switch").click()
    check(pg.evaluate("document.body.classList.contains('compact')"), "compact sidebar applies at once")
    check(last(pg, "sidebar_compact")[-1]["compact"] is True, "compact choice is sent")
    shot(pg, "2-look-dark-compact")
    pg.locator(".tour .switch").click()
    pg.locator(".tour-theme[data-theme=light]").click()
    shot(pg, "2b-look-light")

    # --- 2b. search engine: the browser's list, the choice is sent, the sentence follows it
    next_step(pg)
    check(title(pg) == "How do you search?", "search step title")
    check(pg.locator(".tour-engine").count() == 6, "all six engines are offered")
    check(pg.locator(".tour-engine[data-engine=google] .tour-tile img").count() == 1, "an engine with a logo shows it")
    check(pg.locator(".tour-engine[data-engine=bing] .tour-tile img").count() == 0 and pg.locator(".tour-engine[data-engine=bing] .tour-tile svg").count() == 1, "an engine without a logo keeps the search icon")
    check(pg.locator(".tour-engine.on").count() == 1 and pg.locator(".tour-engine.on").get_attribute("data-engine") == "ecosia", "the browser's current engine is marked")
    check(pg.locator(".tour-ring").is_visible(), "spotlight is on the address bar")
    pg.get_by_role("button", name="Google", exact=True).click()
    check(last(pg, "set_search_engine") and last(pg, "set_search_engine")[-1]["id"] == "google", "choosing an engine sends set_search_engine")
    check(pg.locator(".tour-engine.on").get_attribute("data-engine") == "google", "the chosen engine is marked")
    check("goes to Google." in pg.locator(".tour-search-preview").text_content(), "the example sentence names the chosen engine")
    shot(pg, "2b-search")
    next_step(pg)  # search -> import

    # --- 3. import: two cards that send the existing commands
    check(title(pg) == "Bring your things along", "step 3 title")
    check(pg.locator(".tour-card").count() == 2, "two import cards")
    check(pg.locator(".tour-card").first.locator(".tour-tile img").count() == 1, "a browser with a logo shows it")
    check(pg.locator(".tour-card").nth(1).locator(".tour-tile").text_content() == "C", "a browser without a logo keeps its letter")
    check(pg.locator(".tour-back").is_visible(), "Back is available after the first step")
    pg.get_by_role("button", name="Import from Arc").click()
    check(last(pg, "import_arc") and last(pg, "import_arc")[-1].get("spaces") is True, "Arc import sends spaces + passwords")
    check(pg.get_by_role("button", name="Import from Arc").is_disabled(), "import button locks while importing")
    pg.evaluate("window.__importFinished({ok:false, message:'Arc’s data folder was not found.'})")
    pg.wait_for_timeout(50)
    check("was not found" in pg.locator(".tour-card").first.locator(".note").text_content(), "import result shows in the card")
    check(pg.get_by_role("button", name="Import from Arc").is_enabled(), "import button unlocks after the result")
    check(pg.locator(".tour-card").nth(1).locator(".note").text_content() == "", "a result goes only to the import that started")
    shot(pg, "3-import")

    # --- 4. spaces: the form creates a space, then the step shows it
    next_step(pg)
    check(title(pg) == "Keep things in their rooms", "step 4 title")
    check(pg.locator(".tour-ring").is_visible(), "spotlight is on the footer with the space dots")
    create = pg.get_by_role("button", name="Create space")
    check(create.is_disabled(), "Create is disabled until a name is given")
    pg.get_by_role("button", name="Work", exact=True).click()
    check(pg.locator("input[aria-label='Space name']").input_value() == "Work", "suggested name fills the field")
    check(create.is_enabled(), "Create is enabled with a name")
    pg.locator(".swatches button").nth(3).click()
    pg.locator(".icons button[aria-label=palette]").click()
    pg.get_by_role("button", name="Separate logins").click()
    shot(pg, "4-spaces-form")
    create.click()
    pg.wait_for_timeout(120)
    msg = last(pg, "add_space")
    check(msg and msg[-1]["name"] == "Work", "create sends add_space with the name")
    check(msg and msg[-1]["icon"] == "palette", "create sends the chosen icon")
    check(msg and msg[-1]["new_profile"] == "Work", "separate logins asks for a new profile named after the space")
    check(pg.locator(".tour-made").count() == 1, "step shows the space as made")
    check(pg.get_by_role("button", name="Continue").count() == 1, "footer offers Continue after creating")
    # The browser answers with the new space as the current one.
    spaces = [{"id": "s1", "profile_id": "p1", "name": "Home", "icon": "house", "color": "#6dc5e2"},
              {"id": "s2", "profile_id": "p2", "name": "Work", "icon": "palette", "color": msg[-1]["color"]}]
    profiles = [{"id": "p1", "name": "Personal", "tab_retention_hours": 48, "cookie_retention_hours": 0, "cache_retention_hours": 0, "history_retention_hours": 0},
                {"id": "p2", "name": "Work", "tab_retention_hours": 48, "cookie_retention_hours": 0, "cache_retention_hours": 0, "history_retention_hours": 0}]
    pg.evaluate(f"window.__setState(makeState({{spaces:{json.dumps(spaces)}, profiles:{json.dumps(profiles)}, current:'s2', welcome:true}}))")
    pg.wait_for_timeout(120)
    check(pg.locator(".tour-made").count() == 1, "space made card survives the browser's state push")
    check(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--space').trim()").lower() == msg[-1]["color"].lower(), "tour accent follows the new space colour")
    check(pg.locator("#dots .sp").count() == 2, "sidebar shows both spaces")
    shot(pg, "4b-space-made")

    # --- 5. default browser: status arrives from the browser, button makes poof default
    next_step(pg)
    check(title(pg) == "Make poof your browser?", "step 5 title")
    pg.evaluate("window.__setDefaultBrowser({supported:true,is_default:false})")
    pg.wait_for_timeout(50)
    check(pg.get_by_role("button", name="Make poof default").is_visible(), "make-default button appears when poof is not default")
    check(pg.get_by_role("button", name="Maybe later").count() == 1, "footer says Maybe later when not default")
    pg.get_by_role("button", name="Make poof default").click()
    check(last(pg, "set_default_browser"), "make default sends set_default_browser")
    pg.evaluate("window.__setDefaultBrowser({supported:true,is_default:true})")
    pg.wait_for_timeout(50)
    check(pg.get_by_role("button", name="Make poof default").is_hidden(), "button hides once poof is default")
    check(pg.get_by_role("button", name="Continue").count() == 1, "footer says Continue once poof is default")
    shot(pg, "5-default")

    # --- 6. ready: shortcuts come from the browser's own bindings
    next_step(pg)
    check(title(pg) == "You’re all set", "step 6 title")
    check(pg.locator(".tour-tip").count() == 4, "four key tips shown")
    check(pg.locator(".tour-tip kbd").first.text_content() == "Ctrl", "tips read the user's chords")
    shot(pg, "6-ready")
    pg.get_by_role("button", name="Start browsing").click()
    pg.wait_for_timeout(120)
    check(last(pg, "welcome_done"), "finishing sends welcome_done")
    check(pg.locator(".tour").count() == 0, "tour is gone after finishing")
    check(pg.locator(".pal").count() == 1 and pg.locator(".nt").count() == 0, "the command palette shows after the tour (there is no start page)")

    # --- 7. the tour does not come back in the same run, even if the browser still says so
    open_tour(pg)
    check(pg.locator(".tour").count() == 0, "a repeated state push does not reopen the tour in this run")

    b.close()

def fresh(b):
    pg = b.new_page(viewport={"width": 1280, "height": 800})
    pg.goto("file://" + os.path.join(HERE, "sidebar.html"))
    pg.add_script_tag(content=FIX)
    pg.evaluate("window.__sent=[]")
    return pg

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    errors = []
    # --- 8. Escape on the first step ends the tour and records it
    pg = fresh(b)
    pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    open_tour(pg)
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(100)
    check(last(pg, "welcome_done"), "Escape ends the tour and sends welcome_done")
    check(pg.locator(".tour").count() == 0, "Escape closes the tour")

    # --- 9. Skip tour from the header, on a later step
    pg = fresh(b)
    open_tour(pg)
    next_step(pg); next_step(pg)
    pg.get_by_role("button", name="Skip tour").click()
    pg.wait_for_timeout(100)
    check(last(pg, "welcome_done") and pg.locator(".tour").count() == 0, "Skip tour ends it from any step")

    # --- 10. Arrow keys step through; the step dots jump
    pg = fresh(b)
    open_tour(pg)
    pg.locator(".tour").focus()
    pg.keyboard.press("ArrowRight")
    pg.wait_for_timeout(100)
    check(title(pg) == "Make it yours", "ArrowRight goes to the next step")
    pg.keyboard.press("ArrowLeft")
    pg.wait_for_timeout(100)
    check(title(pg) == "Hi, welcome to poof.", "ArrowLeft goes back")
    pg.get_by_role("button", name="Step 6 of 7: Default browser").click()
    pg.wait_for_timeout(100)
    check(title(pg) == "Make poof your browser?", "a step dot jumps to its step")
    check(pg.locator(".tour-rail button.on").get_attribute("aria-current") == "step", "current step is announced")
    pg.keyboard.press("Escape")

    # --- 11. Closing the window mid-tour leaves it unfinished: no welcome_done was sent
    pg = fresh(b)
    open_tour(pg)
    next_step(pg)
    check(not last(pg, "welcome_done"), "an unfinished tour is not marked done")

    # --- 12. An existing profile (no tour flag) gets the start page, not the tour
    pg = fresh(b)
    pg.evaluate("window.__setState(makeState({welcome:false}))")
    pg.wait_for_timeout(120)
    check(pg.locator(".tour").count() == 0, "a profile that finished the tour sees no tour")

    # --- 13. Settings: the tour can be started again from Settings
    pg = fresh(b)
    pg.evaluate("window.__setState(makeState({welcome:false}))")
    pg.wait_for_timeout(120)
    pg.locator("#foot .ib").first.click()
    pg.get_by_role("button", name="Start tour").click()
    pg.wait_for_timeout(120)
    check(pg.locator(".tour").count() == 1, "Settings > Welcome tour opens the tour again")
    pg.keyboard.press("Escape")

    # --- 14. Settings still work after the shared import and default-browser code moved
    pg = fresh(b)
    pg.evaluate("window.__setState(makeState({welcome:false}))")
    pg.wait_for_timeout(120)
    pg.locator("#foot .ib").first.click()
    pg.wait_for_timeout(120)
    pg.evaluate("window.__setDefaultBrowser({supported:true,is_default:false})")
    pg.wait_for_timeout(50)
    check(pg.get_by_role("button", name="Make default", exact=True).is_visible(), "Settings > General: make-default button shows when poof is not default")
    pg.evaluate("window.__setDefaultBrowser({supported:true,is_default:true})")
    pg.wait_for_timeout(50)
    check(pg.get_by_role("button", name="Make default", exact=True).is_hidden(), "Settings > General: button hides once poof is default")
    pg.get_by_role("tab", name="Import & backup").click()
    pg.wait_for_timeout(120)
    pg.get_by_role("button", name="Import from Arc").click()
    check(last(pg, "import_arc"), "Settings > Import: Arc import sends import_arc")
    pg.evaluate("window.__importFinished({ok:true, message:'Imported 2 spaces.'})")
    pg.wait_for_timeout(50)
    # The panel's status lines are: backup (first), Arc, Chrome.
    arc_note = pg.locator(".settings-panel .note[role=status]").nth(1).text_content()
    chrome_note = pg.locator(".settings-panel .note[role=status]").nth(2).text_content()
    check(arc_note == "Imported 2 spaces." and chrome_note == "", "Settings > Import: the result shows only under the Arc import")
    check(pg.get_by_role("button", name="Import from Chrome").is_enabled(), "Settings > Import: other import buttons unlock after a result")
    b.close()

print("errors:", errors)
print(f"{sum(1 for ok_,_ in ok if ok_)}/{len(ok)} checks passed")
if not all(ok_ for ok_,_ in ok) or errors:
    sys.exit(1)
