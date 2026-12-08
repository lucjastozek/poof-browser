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
  showFloatMenu(pointRect(e), items); // a right-click menu, at the pointer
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
