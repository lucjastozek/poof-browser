/* ---------- extensions: the list from the browser, the toolbar pins, and opening the manager ----------
   The browser calls `window.__setExts` with every installed extension: { dir, name, version, icon,
   description, permissions, enabled, pinned }. The manager (extensions-view.js) floats over the page,
   like the command palette. The toolbar shows the pinned, turned-on extensions. */

/* The extension the manager should open on (a pinned icon's), or null. */
let extFocus = null;

window.__setExts = (list) => {
  EXTS = list;
  paintPinnedExts();
  if (ov === "ext") paintExtView();
};

/* Opens the manager, optionally on one extension's details (from its pinned icon). */
function openExtensions(dir) {
  extFocus = dir || null;
  openView("ext");
}

/* An extension's icon. Extensions ship their icons inside the folder, sent as data: URIs, which the
   favicon helper does not show, so they are drawn here. */
function extIcon(x) {
  const w = el("span", "ext-icon");
  if (x.icon) {
    const img = el("img");
    img.src = x.icon;
    img.alt = "";
    w.append(img);
  } else {
    // No icon in the folder: the extension's initial, so it is not mistaken for the puzzle button.
    w.append(
      el("span", "ext-letter", (x.name || "?").trim().charAt(0).toUpperCase()),
    );
  }
  return w;
}

/* One button per pinned, turned-on extension, after the puzzle button. A click opens its popup in a
   tab, or its details when it has no popup. The right-click menu is Chrome's: options, manage, the store
   page, unpin, remove. */
function paintPinnedExts() {
  const box = $("pinnedExts");
  if (!box) return;
  box.replaceChildren(
    ...EXTS.filter((x) => x.pinned && x.enabled).map((x) => {
      const b = el("button", "pinned-ext");
      b.type = "button";
      b.title = x.name;
      b.setAttribute("aria-label", x.name);
      b.append(extIcon(x));
      b.onclick = () => togglePinnedPopup(x, b);
      b.oncontextmenu = (e) => {
        e.preventDefault();
        showPinnedMenu(e, x);
      };
      b.onkeydown = (e) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          const r = b.getBoundingClientRect();
          showPinnedMenu({ clientX: r.left, clientY: r.bottom }, x);
        }
      };
      return b;
    }),
  );
}

function showPinnedMenu(e, x) {
  const items = [];
  if (x.options_url)
    items.push(["Options", () => go({ cmd: "new_tab", input: x.options_url })]);
  items.push(["Manage extension", () => openExtensions(x.dir)]);
  if (STORE_ID.test(x.dir))
    items.push([
      "Web Store page",
      () =>
        go({
          cmd: "new_tab",
          input: "https://chromewebstore.google.com/detail/" + x.dir,
        }),
    ]);
  items.push("-");
  items.push([
    "Unpin from toolbar",
    () => send({ cmd: "pin_ext", dir: x.dir, on: false }),
  ]);
  items.push(["Remove from poof", () => openExtensions(x.dir)]);
  showExtMenu(e, items);
}

/* A small menu at the pointer, like the browser's own. `items` are [label, action] pairs or "-".
   It floats over a picture of the page (the same overlay as the command palette), so the page cannot cover
   it. It closes on a click outside, Escape, or an item. Arrow keys move between items. */
let extMenuEl = null;
/* Takes the menu off the screen and stops listening for it. */
function dismissExtMenu() {
  if (!extMenuEl) return;
  extMenuEl.remove();
  extMenuEl = null;
  document.removeEventListener("pointerdown", onExtMenuOutside, true);
  document.removeEventListener("keydown", onExtMenuKey, true);
}
/* Closes the menu and, when the menu opened the picture of the page, that view too. */
function closeExtMenu() {
  if (!extMenuEl) return;
  dismissExtMenu();
  if (ov === "extmenu") closeView();
}
function onExtMenuOutside(e) {
  if (extMenuEl && !extMenuEl.contains(e.target)) closeExtMenu();
}
function onExtMenuKey(e) {
  if (!extMenuEl) return;
  const items = [...extMenuEl.querySelectorAll("button")];
  const at = items.indexOf(document.activeElement);
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopImmediatePropagation(); // closes the menu, not the manager behind it
    closeExtMenu();
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    e.stopImmediatePropagation();
    const next =
      (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }
}
function showExtMenu(e, items) {
  closeExtMenu();
  if (ov) return paintExtMenu(e, items); // another view is open: the menu goes over it
  if (!(S && S.active)) {
    openView("extmenu"); // no page: nothing can cover the menu
    return paintExtMenu(e, items);
  }
  // A page is showing: it is captured, and the menu appears over the picture once the sidebar has it. Until
  // then the page is still on screen, and would cover the menu.
  openView("extmenu");
  window.__whenBackdrop(() => {
    if (ov === "extmenu") paintExtMenu(e, items);
  });
}

function paintExtMenu(e, items) {
  const menu = el("div", "ext-menu");
  menu.setAttribute("role", "menu");
  items.forEach((it) => {
    if (it === "-") {
      const sep = el("div", "ext-menu-sep");
      sep.setAttribute("role", "separator");
      menu.append(sep);
      return;
    }
    const b = el("button", "ext-menu-item", it[0]);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.onclick = () => {
      // Dismiss the menu first; the item may open another view, which must not be closed again.
      dismissExtMenu();
      it[1]();
      if (ov === "extmenu") closeView(); // an item that only sends a command leaves the picture to close
    };
    menu.append(b);
  });
  document.body.append(menu);
  extMenuEl = menu;
  const x = Math.max(6, Math.min(e.clientX, innerWidth - menu.offsetWidth - 6));
  const y = Math.max(
    6,
    Math.min(e.clientY, innerHeight - menu.offsetHeight - 6),
  );
  menu.style.left = x + "px";
  menu.style.top = y + "px";
  document.addEventListener("pointerdown", onExtMenuOutside, true);
  document.addEventListener("keydown", onExtMenuKey, true);
  const first = menu.querySelector("button");
  if (first) first.focus({ preventScroll: true });
}

/* The view behind the menu: nothing of its own, just the picture of the page it floats over. */
function buildExtMenuView(v) {
  v.replaceChildren();
}
send({ cmd: "list_ext" });

/* The popup of a pinned icon: a bubble under the toolbar. The icon toggles it; a click on the page or the
   sidebar, or Escape, closes it. An extension with no popup shows its details instead. */
let extPopupDir = null; // the extension whose popup is open, or null
let extPopupButton = null; // its pinned icon, while the popup is on its way (it shows busy until then)
function clearPopupBusy() {
  if (extPopupButton) extPopupButton.classList.remove("busy");
  extPopupButton = null;
}
function togglePinnedPopup(x, button) {
  if (extPopupDir === x.dir) return closeExtPopup();
  if (!x.popup_url) return openExtensions(x.dir);
  const r = button.getBoundingClientRect();
  extPopupDir = x.dir;
  // Feedforward: the icon is busy from the click until the popup is shown.
  clearPopupBusy();
  extPopupButton = button;
  button.classList.add("busy");
  send({ cmd: "ext_popup", url: x.popup_url, right: r.right });
}
function closeExtPopup() {
  if (!extPopupDir) return;
  extPopupDir = null;
  clearPopupBusy();
  send({ cmd: "ext_popup_close" });
}
// A press anywhere in the sidebar closes the popup, except on a pinned icon (its own click toggles it).
document.addEventListener(
  "pointerdown",
  (e) => {
    if (extPopupDir && !(e.target.closest && e.target.closest(".pinned-ext")))
      closeExtPopup();
  },
  true,
);
document.addEventListener("keydown", (e) => {
  if (extPopupDir && e.key === "Escape") closeExtPopup();
});
// The browser closes the popup itself on a click in the page, or when a view opens over the page.
window.__extPopupClosed = () => {
  extPopupDir = null;
  clearPopupBusy();
};
// The popup is shown: the icon is no longer busy (it stays the open popup's icon until closed).
window.__extPopupReady = () => clearPopupBusy();
