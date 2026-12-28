"""The extensions manager (an overlay over the page), the toolbar pins, installing, and the Web Store button."""
import os, sys, json, re
from playwright.sync_api import sync_playwright
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
FIX = open(os.path.join(HERE, "fixture.js")).read()
SHOTS = os.path.join(HERE, "shots"); os.makedirs(SHOTS, exist_ok=True)
STORE_JS = open(os.path.join(ROOT, "src", "browser", "js", "store-button.js")).read()
IPC_JS = open(os.path.join(ROOT, "src", "browser", "js", "ipc-guard.js")).read()
ok = []
PAGE_ERRORS = []

def check(c, label):
    ok.append(bool(c)); print(("PASS " if c else "FAIL ") + label + ("" if c or not PAGE_ERRORS else "  [page error: " + PAGE_ERRORS[-1] + "]"))

TAB = {"id": "t1", "title": "Docs", "url": "https://docs.test/", "favicon": None, "loaded": True, "folder_id": None,
       "awake": False, "dev": False, "errors": 0, "space_id": "s1", "kind": "normal"}
PAGE = {"welcome": False, "tabs": [TAB], "active": "t1"}
NO_PAGE = {"welcome": False, "tabs": [], "active": None}
STORE_ID = "abcdefghijklmnopabcdefghijklmnop"
EXTS = [
    {"dir": "adblock", "name": "Ad Blocker", "version": "2.1", "icon": None, "description": "Blocks ads and trackers on pages.",
     "permissions": ["storage", "<all_urls>", "tabs"], "enabled": True, "pinned": True,
     "options_url": "chrome-extension://adblock/options.html", "popup_url": "chrome-extension://adblock/popup.html"},
    {"dir": "notes", "name": "Quick Notes", "version": "0.9", "icon": None, "description": "Take notes in a side panel.",
     "permissions": [], "enabled": False, "pinned": True},
    {"dir": STORE_ID, "name": "Color Picker", "version": "1.0", "icon": None, "description": "Pick colours from any page.",
     "permissions": ["activeTab"], "enabled": True, "pinned": False},
]

def fresh(b, over=None):
    pg = b.new_page(viewport={"width": 1280, "height": 800})
    pg.on("pageerror", lambda e: (PAGE_ERRORS.append(str(e))))
    pg.goto("file://" + os.path.join(HERE, "sidebar.html"))
    pg.add_script_tag(content=FIX)
    pg.evaluate("window.__sent = []")
    pg.evaluate("(o) => window.__setState(makeState(o))", over or NO_PAGE)
    pg.wait_for_timeout(60)
    return pg

def set_exts(pg, list_=EXTS):
    pg.evaluate("(l) => window.__setExts(l)", list_)
    pg.wait_for_timeout(40)

def sent(pg, cmd):
    return [m for m in pg.evaluate("window.__sent") if m.get("cmd") == cmd]

def pick_tool(pg, label):
    # The tools menu is a native popover: the browser reports a pick by the row's position.
    pg.locator("#toolsBtn").click(); pg.wait_for_timeout(40)
    pg.evaluate("(l) => window.__toolsPick(toolsRows.findIndex((r) => r.label === l))", label)
    pg.wait_for_timeout(60)

def shown(pg, sel):
    return pg.evaluate("(s) => { const e = document.querySelector(s); return !!e && e.offsetParent !== null; }", sel)

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)

    # --- 0. the toolbar pins need the list from the start: the sidebar asks for it when it loads
    pg0 = b.new_page(viewport={"width": 1280, "height": 800})
    pg0.goto("file://" + os.path.join(HERE, "sidebar.html"))
    check(any(m.get("cmd") == "list_ext" for m in pg0.evaluate("window.__sent")), "the sidebar asks for the extension list when it loads")
    pg0.close()

    # --- 1. the manager is an overlay over the page, from the page tools menu
    pg = fresh(b, PAGE)
    set_exts(pg)
    pick_tool(pg, "Extensions")
    check(shown(pg, ".ext-panel"), "the page tools menu's Extensions item opens the manager")
    check(sent(pg, "overlay") and sent(pg, "overlay")[-1].get("snapshot") is True, "over a page: the browser captures the page behind it")
    pg.evaluate("window.__pageBackdrop('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')"); pg.wait_for_timeout(200)
    check(pg.evaluate("document.getElementById('stage').classList.contains('has-backdrop')"), "the dimmed page shows behind the manager")
    pg.screenshot(path=os.path.join(SHOTS, "ext-over-page.png"))

    # --- 2. the palette's Extensions command keeps the same picture (one overlay replaces the other)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(40)
    pg.evaluate("window.__openNewTab()"); pg.wait_for_timeout(40)
    pg.evaluate("window.__pageBackdrop('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')"); pg.wait_for_timeout(200)
    pg.locator(".pal-input").fill("extensions"); pg.wait_for_timeout(40)
    pg.locator(".pal-row").filter(has=pg.locator(".pal-ttl", has_text=re.compile("^Extensions$"))).first.click(); pg.wait_for_timeout(60)
    check(shown(pg, ".ext-panel"), "the palette's Extensions command opens the manager")
    check(pg.evaluate("document.getElementById('stage').classList.contains('has-backdrop')"), "switching from the palette keeps the dimmed page")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(40)
    check(not shown(pg, ".ext-panel") and not pg.evaluate("document.getElementById('stage').classList.contains('has-backdrop')"), "Escape closes the manager and the picture goes")
    pg.close()

    # --- 3. with no page: the manager over the blank stage; an empty list says what to do
    pg = fresh(b, NO_PAGE)
    pg.evaluate("window.__openNewTab()"); pg.wait_for_timeout(30)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(30)
    pg.evaluate("openView('ext')"); pg.wait_for_timeout(40)
    set_exts(pg, [])
    check(shown(pg, ".ext-empty"), "no extensions: the empty state shows")
    check(not sent(pg, "overlay") or sent(pg, "overlay")[-1].get("snapshot") is False, "with no page there is no picture to take")
    pg.locator(".ext-empty button").click(); pg.wait_for_timeout(30)
    check(sent(pg, "new_tab") and sent(pg, "new_tab")[-1].get("input") == "https://chromewebstore.google.com/", "its button opens the Web Store")
    pg.close()

    # --- 4. the list: counts, pins on the toolbar, details
    pg = fresh(b, PAGE)
    pg.evaluate("openView('ext')"); pg.wait_for_timeout(40)
    set_exts(pg)
    check(pg.locator(".ext-card").count() == 3, "every installed extension is listed")
    check(pg.locator(".ext-count").text_content() == "3 installed · 2 pinned", f"the count says how many are pinned ({pg.locator('.ext-count').text_content()})")
    check(pg.locator("#pinnedExts .pinned-ext").count() == 1, "the toolbar shows only pinned, turned-on extensions")
    check(pg.locator("#pinnedExts .pinned-ext").first.get_attribute("aria-label") == "Ad Blocker", "the toolbar icon is the pinned extension")
    card = pg.locator(".ext-card[data-dir=adblock]")
    check(card.locator(".ext-body").is_hidden(), "a card starts closed")
    card.locator(".ext-head").click(); pg.wait_for_timeout(30)
    check(card.locator(".ext-body").is_visible(), "a card opens to its details")
    perms = card.locator(".ext-perm-list li").all_text_contents()
    check("Save data for the extension" in perms and "Read and change every website you visit" in perms, f"permissions are said in plain words ({perms})")
    check(card.locator(".ext-desc").text_content() == "Blocks ads and trackers on pages.", "the description is shown")
    pg.screenshot(path=os.path.join(SHOTS, "ext-list.png"))

    # --- 5. pin, on/off, and the restart line
    card.locator(".switch").nth(0).click(); pg.wait_for_timeout(30)
    check(sent(pg, "pin_ext") and sent(pg, "pin_ext")[-1] == {"cmd": "pin_ext", "dir": "adblock", "on": False}, "turning the pin switch off sends pin_ext")
    card.locator(".switch").nth(1).click(); pg.wait_for_timeout(30)
    check(sent(pg, "set_ext_enabled") and sent(pg, "set_ext_enabled")[-1]["on"] is False, "turning an extension off sends set_ext_enabled")
    check(shown(pg, ".ext-notice") and "after you restart" in pg.locator(".ext-notice").text_content(), "the restart line says the change applies after a restart")
    pg.locator(".ext-notice button").click(); pg.wait_for_timeout(20)
    check(not shown(pg, ".ext-notice"), "the restart line can be dismissed")

    # --- 6. remove needs a second click
    card.locator("button", has_text="Remove").click(); pg.wait_for_timeout(20)
    check("Remove Ad Blocker?" in card.locator(".ext-confirm").text_content(), "remove asks first")
    check(not sent(pg, "remove_ext"), "nothing is removed before the confirmation")
    card.locator("button", has_text="Cancel").click(); pg.wait_for_timeout(20)
    card.locator("button", has_text="Remove").click(); pg.wait_for_timeout(20)
    card.locator(".ext-foot button.danger").click(); pg.wait_for_timeout(20)
    check(sent(pg, "remove_ext") and sent(pg, "remove_ext")[-1]["dir"] == "adblock", "confirming sends remove_ext")

    # --- 7. no paste box: the Web Store is linked at the bottom instead
    check(pg.locator(".ext-input").count() == 0 and pg.locator(".ext-panel input").count() == 0, "the manager has no field for pasting an ID")
    store_link = pg.locator(".ext-store")
    check(store_link.is_visible() and "Chrome Web Store" in store_link.text_content(), "the Chrome Web Store is linked at the bottom")
    store_link.click(); pg.wait_for_timeout(30)
    check(sent(pg, "new_tab") and sent(pg, "new_tab")[-1]["input"] == "https://chromewebstore.google.com/", "the link opens the Web Store")
    pg.close()

    # --- 8. pinned icons: a click opens the popup (or the details); right-click gives Chrome's menu
    pg = fresh(b, PAGE)
    set_exts(pg)
    pinned = pg.locator("#pinnedExts .pinned-ext").first
    pinned.click(); pg.wait_for_timeout(30)
    popups = sent(pg, "ext_popup")
    check(popups and popups[-1]["url"] == "chrome-extension://adblock/popup.html" and isinstance(popups[-1]["right"], (int, float)), "a click on a pinned icon asks for its popup, under the icon")
    check(not sent(pg, "new_tab"), "the popup is not a tab")
    pinned.click(); pg.wait_for_timeout(30)
    check(sent(pg, "ext_popup_close"), "a second click on the icon closes the popup")
    pinned.click(); pg.wait_for_timeout(30)
    check(len(sent(pg, "ext_popup")) == 2, "the icon opens it again")
    pg.evaluate("window.__extPopupClosed()")  # the browser closed it itself (a click on the page)
    pinned.click(); pg.wait_for_timeout(30)
    check(len(sent(pg, "ext_popup")) == 3, "after the browser closed it, the next click opens it again")
    pg.evaluate("window.__sent = []")
    pg.mouse.click(600, 400); pg.wait_for_timeout(30)
    check(sent(pg, "ext_popup_close"), "a click elsewhere in the sidebar closes the popup")
    pinned.click(); pg.wait_for_timeout(30)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(30)
    check(sent(pg, "ext_popup_close"), "Escape closes the popup")
    pg.evaluate("window.__sent = []")
    pinned.click(button="right"); pg.wait_for_timeout(30)
    check(sent(pg, "overlay") and sent(pg, "overlay")[-1].get("snapshot") is True, "the menu takes a picture of the page, so the page cannot cover it")
    check(pg.locator(".float-menu").count() == 0, "the menu waits for the picture (the page is still on screen until then)")
    pg.evaluate("window.__pageBackdrop('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=')"); pg.wait_for_timeout(200)
    check(pg.locator(".float-menu").count() == 1, "once the picture is in place, the menu appears")
    check(sent(pg, "backdrop_ready"), "the sidebar reports the picture, so the browser hides the page")
    pg.evaluate("window.dispatchEvent(new Event('blur'))"); pg.wait_for_timeout(20)
    check(pg.locator(".float-menu").count() == 1, "the menu stays open when focus moves (a blur does not close it)")
    items = pg.locator(".float-menu [role=menuitem]").all_text_contents()
    check(items == ["Options", "Manage extension", "Unpin from toolbar", "Remove from poof"], f"right-click gives Chrome's menu ({items})")
    check(pg.locator(".float-menu-sep").count() == 1, "the menu has the separator before the removal items")
    check(not sent(pg, "float_menu"), "the menu is not a separate native view")
    pg.locator(".float-menu [role=menuitem]", has_text="Options").click(); pg.wait_for_timeout(30)
    check(sent(pg, "new_tab") and sent(pg, "new_tab")[-1]["input"] == "chrome-extension://adblock/options.html", "Options opens the options page in a tab")
    check(pg.locator(".float-menu").count() == 0, "the menu closes after an item")
    pinned.click(button="right"); pg.wait_for_timeout(30); pg.evaluate("window.__pageBackdrop(null)"); pg.wait_for_timeout(40)
    pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(20)
    check(pg.evaluate("document.activeElement.textContent") == "Manage extension", "arrow keys move through the menu")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(30)
    check(pg.locator(".float-menu").count() == 0, "Escape closes the menu")
    pinned.focus(); pg.keyboard.press("Shift+F10"); pg.wait_for_timeout(30); pg.evaluate("window.__pageBackdrop(null)"); pg.wait_for_timeout(40)
    check(pg.locator(".float-menu").count() == 1, "Shift+F10 on a pinned icon opens the same menu")
    pg.keyboard.press("Escape")
    pinned.click(button="right"); pg.wait_for_timeout(30); pg.evaluate("window.__pageBackdrop(null)"); pg.wait_for_timeout(40)
    pg.locator(".float-menu [role=menuitem]", has_text="Unpin from toolbar").click(); pg.wait_for_timeout(30)
    check(sent(pg, "pin_ext") and sent(pg, "pin_ext")[-1] == {"cmd": "pin_ext", "dir": "adblock", "on": False}, "Unpin from the menu sends pin_ext")
    pg.close()

    # --- 8a. a menu closed before its picture arrives does not appear afterwards; with no page, it appears at once
    pg = fresh(b, PAGE)
    set_exts(pg)
    pg.locator("#pinnedExts .pinned-ext").first.click(button="right"); pg.wait_for_timeout(20)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(20)
    pg.evaluate("window.__pageBackdrop(null)"); pg.wait_for_timeout(40)
    check(pg.locator(".float-menu").count() == 0, "Escape before the picture: the menu does not appear later")
    pg.close()
    pg = fresh(b, NO_PAGE)
    set_exts(pg)
    pg.locator("#pinnedExts .pinned-ext").first.click(button="right"); pg.wait_for_timeout(20)
    check(pg.locator(".float-menu").count() == 1, "with no page, the menu appears at once")
    pg.close()

    # --- 8b. an extension without a popup: a click opens its details, and the menu has no Options
    pg = fresh(b, PAGE)
    set_exts(pg, [dict(EXTS[1], pinned=True, enabled=True)])
    pg.locator("#pinnedExts .pinned-ext").first.click(); pg.wait_for_timeout(30)
    check(shown(pg, ".ext-panel") and pg.locator(".ext-card[data-dir=notes] .ext-body").is_visible(), "without a popup, a click opens the extension's details")
    pg.close()

    # --- 9. the Web Store button: the real markup of a detail page (Polish), Google's handler never runs
    STORE_HTML = """<!doctype html><html><head><meta charset="utf-8"></head><body><h1>Color Picker</h1>
<button class="UywwFc-LgbsSe Bd8P3" jscontroller="O626Fe" data-idom-class="Bd8P3" jsname="wQO0od" jslog="177592"><span class="XjoK4b"></span><span class="MMvswb"></span><span class="UTNHae"></span><span class="UywwFc-RLmnJb"></span><span class="UywwFc-kBDsod-Rtc0Jf" jsname="Xr1QTb"></span><span jsname="V67aGc" class="UywwFc-vQzf8d">Dodaj do Chrome</span><span class="UywwFc-kBDsod-Rtc0Jf" jsname="UkTUqb"></span></button>
<button id="remove" jsname="wQO0od" data-idom-class="Bd8P3"><span>Usuń z Chrome</span></button>
<button id="other">Share</button>
<script>
  // Stands in for Google's own click handler: it would start the install and its download.
  window.__googleHandled = 0;
  document.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => window.__googleHandled++));
</script></body></html>"""

    def store_page(url, html=STORE_HTML):
        ctx = b.new_context(viewport={"width": 1280, "height": 800})
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: PAGE_ERRORS.append(str(e)))
        pg.add_init_script("window.__sent = []; window.ipc = { postMessage(m) { window.__sent.push(JSON.parse(m)); } };")
        pg.add_init_script(IPC_JS)
        pg.add_init_script(STORE_JS)
        pg.route("https://**/*", lambda r: r.fulfill(status=200, content_type="text/html; charset=utf-8", body=html))
        pg.goto(url); pg.wait_for_timeout(120)
        return ctx, pg

    url = "https://chromewebstore.google.com/detail/color-picker/" + STORE_ID
    ctx, sp = store_page(url)
    check(sp.locator("#other").text_content() == "Share", "other buttons on the store page are untouched")
    check(sp.evaluate("document.querySelector('[data-poof-add]').textContent") == "Add to poof", "the Polish 'Dodaj do Chrome' button now says 'Add to poof'")
    # the store re-renders the label back to Polish before anyone clicks: it is put back, and a button the
    # store adds later is labelled too
    sp.evaluate("document.querySelector('span[jsname=V67aGc]').textContent = 'Dodaj do Chrome'"); sp.wait_for_timeout(60)
    check(sp.locator("button[data-poof-add]").text_content() == "Add to poof", "when the store resets the label, it is put back")
    sp.evaluate("document.body.insertAdjacentHTML('beforeend', \"<button id='late' jsname='wQO0od' data-idom-class='Bd8P3'><span>Dodaj do Chrome</span></button>\")")
    sp.wait_for_timeout(60)
    check(sp.locator("#late").text_content() == "Add to poof", "a button added later is labelled too")
    sp.evaluate("document.getElementById('late').remove()")
    check(sp.locator("#remove").text_content() == "Usuń z Chrome", "a button that says remove is left alone")
    sp.locator("button[data-poof-add]").click(); sp.wait_for_timeout(40)
    check(sp.evaluate("window.__sent.filter(m => m.t === 'store_install').length") == 1 and sp.evaluate("window.__sent.filter(m => m.cmd === 'install_ext').length") == 0, "clicking it asks the browser to install this page's extension")
    check(sp.evaluate("window.__googleHandled") == 0, "Google's own click handler never runs, so no install or download starts there")
    check(sp.locator("button[data-poof-add]").text_content() == "Adding to poof…", "the button shows progress")
    sp.evaluate("window.__poofExtDone(true, 'Installed Color Picker')"); sp.wait_for_timeout(30)
    check(sp.locator("button[data-poof-add]").text_content() == "Added to poof" and sp.locator("button[data-poof-add]").is_disabled(), "when it is added the button says so and is done")
    sp.evaluate("document.querySelector('button[data-poof-add] span[jsname=V67aGc]').textContent = 'Dodaj do Chrome'"); sp.wait_for_timeout(60)
    check(sp.locator("button[data-poof-add]").text_content() == "Added to poof", "an installed button keeps saying so, whatever the store does")
    ctx.close()

    ctx, sp = store_page(url)
    sp.locator("button[data-poof-add]").click(); sp.wait_for_timeout(30)
    sp.evaluate("window.__poofExtDone(false, 'Couldn’t install: nope')"); sp.wait_for_timeout(30)
    check(sp.locator("button[data-poof-add]").text_content() == "Add to poof" and sp.locator("button[data-poof-add]").is_enabled(), "a failed install puts the button back so it can be tried again")
    ctx.close()

    # the store moves to another detail page without a reload: its button is labelled too
    ctx, sp = store_page(url)
    sp.evaluate("""() => { history.pushState({}, '', '/detail/other/abcdefghijklmnopabcdefghijklmnop'); document.body.insertAdjacentHTML('beforeend', "<button id='next' jsname='wQO0od' data-idom-class='Bd8P3'><span>Add to Chrome</span></button>"); }""")
    sp.wait_for_timeout(80)
    check(sp.locator("#next").text_content() == "Add to poof", "after an in-page move to another detail page, its button is labelled")
    ctx.close()

    # a button inside a shadow root: labelled, and its click installs without reaching the store's handler
    ctx, sp = store_page(url)
    sp.evaluate("""() => { const host = document.createElement('cws-install'); document.body.append(host);
      const root = host.attachShadow({ mode: 'open' }); root.innerHTML = "<button><span>Dodaj do Chrome</span></button>";
      window.__shadowGoogle = 0; root.querySelector('button').addEventListener('click', () => window.__shadowGoogle++); }""")
    sp.wait_for_timeout(80)
    check(sp.evaluate("document.querySelector('cws-install').shadowRoot.querySelector('button').textContent") == "Add to poof", "a button inside a shadow root is labelled")
    sp.evaluate("document.querySelector('cws-install').shadowRoot.querySelector('button').click()"); sp.wait_for_timeout(30)
    check(sp.evaluate("window.__sent.filter(m => m.t === 'store_install').length") == 1 and sp.evaluate("window.__shadowGoogle") == 0, "its click asks the browser to install, and the store's own handler does not run")
    ctx.close()

    # the store is opened on its list, and an extension is opened from there (no reload): the button is labelled
    ctx, sp = store_page("https://chromewebstore.google.com/category/extensions")
    sp.evaluate("""() => { history.pushState({}, '', '/detail/color-picker/abcdefghijklmnopabcdefghijklmnop'); document.body.insertAdjacentHTML('beforeend', "<button id='opened' jsname='wQO0od' data-idom-class='Bd8P3'><span>Add to Chrome</span></button>"); }""")
    sp.wait_for_timeout(80)
    check(sp.locator("#opened").text_content() == "Add to poof", "a detail page opened from the store's list (no reload) gets its button labelled")
    ctx.close()

    # a store that offers "Add to Edge" (it can, without the Chrome user agent) gets the same button
    ctx, sp = store_page(url, '<!doctype html><html><head><meta charset="utf-8"></head><body><button id="edge"><span>Add to Edge</span></button></body></html>')
    check(sp.evaluate("document.querySelector('#edge').textContent") == "Add to poof", "a store that offers 'Add to Edge' gets the same button")
    ctx.close()

    ctx, sp = store_page("https://example.test/page", STORE_HTML)
    check(sp.evaluate("document.querySelector('button').textContent") == "Dodaj do Chrome", "pages that are not the Web Store are left alone")
    ctx.close()

    b.close()

print("errors:", PAGE_ERRORS)
print(f"{sum(ok)}/{len(ok)} checks passed")
sys.exit(0 if all(ok) and not PAGE_ERRORS else 1)
