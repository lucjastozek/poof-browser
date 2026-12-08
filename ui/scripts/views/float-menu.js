/* ---------- floating menu: a short list of actions over the page ----------
   A native page view draws above the sidebar, so a menu that reaches the page cannot just be drawn.
   It opens the "floatmenu" view instead, the same way the palette and settings do: the page is captured
   and hidden, and the menu sits on its picture. Items are `[label, run]` pairs or objects, and "-" is a
   separator. An object may also carry an `icon`, a `tint` (a colour token), a `hint` (a shortcut chord,
   shown at the right) and `disabled`. It closes on a click outside, Escape, Tab or an item. Arrow keys,
   Home and End move between the items that are not disabled. */

const FLOAT_MENU_EDGE = 6; // px kept between the menu and the edges of the window

let floatMenuEl = null; // the open menu, if any
let floatMenuAnchor = null; // the button that opened it: its own click toggles the menu

function isFloatMenuOpen() {
  return !!floatMenuEl;
}

/* A point on the window, as the rectangle a menu is placed against. */
function pointRect(e) {
  return {
    left: e.clientX,
    right: e.clientX,
    top: e.clientY,
    bottom: e.clientY,
  };
}

/* Takes the menu off the screen and stops listening for it. */
function dismissFloatMenu() {
  if (!floatMenuEl) return;
  floatMenuEl.remove();
  floatMenuEl = null;
  if (floatMenuAnchor) floatMenuAnchor.setAttribute("aria-expanded", "false");
  floatMenuAnchor = null;
  document.removeEventListener("pointerdown", onFloatMenuOutside, true);
  document.removeEventListener("keydown", onFloatMenuKey, true);
}

/* Closes the menu and, when the menu opened the picture of the page, that view too. */
function closeFloatMenu() {
  if (!floatMenuEl) return;
  dismissFloatMenu();
  if (ov === "floatmenu") closeView();
}

function onFloatMenuOutside(e) {
  if (!floatMenuEl || floatMenuEl.contains(e.target)) return;
  // The button that opened the menu handles its own click, which closes it.
  if (floatMenuAnchor && floatMenuAnchor.contains(e.target)) return;
  closeFloatMenu();
}

function onFloatMenuKey(e) {
  if (!floatMenuEl) return;
  if (e.key === "Escape" || e.key === "Tab") {
    e.preventDefault();
    e.stopImmediatePropagation(); // closes the menu, not the view behind it
    closeFloatMenu();
    return;
  }
  const buttons = [...floatMenuEl.querySelectorAll("button:not(:disabled)")];
  const next = menuKeyTarget(
    e.key,
    buttons.length,
    buttons.indexOf(document.activeElement),
  );
  if (next < 0) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  buttons[next].focus();
}

/* A rectangle is placed by its left or right edge and its bottom edge; `gap` is the space below it. */
function placeFloatMenu(menu, at, { align = "start", gap = 0 } = {}) {
  const x = align === "end" ? at.right - menu.offsetWidth : at.left;
  const y = at.bottom + gap;
  menu.style.left =
    keepBetween(
      x,
      FLOAT_MENU_EDGE,
      innerWidth - menu.offsetWidth - FLOAT_MENU_EDGE,
    ) + "px";
  menu.style.top =
    keepBetween(
      y,
      FLOAT_MENU_EDGE,
      innerHeight - menu.offsetHeight - FLOAT_MENU_EDGE,
    ) + "px";
  menu.style.transformOrigin = align === "end" ? "top right" : "top left";
}

function keepBetween(value, low, high) {
  return Math.max(low, Math.min(value, high));
}

/* The coloured chip behind an item's icon. The tint is a token name, such as "--tool-capture". */
function floatMenuChip(item) {
  const chip = el("span", "float-menu-chip");
  if (item.tint) chip.style.setProperty("--tint", `var(${item.tint})`);
  chip.append(ic(item.icon, 15));
  return chip;
}

function floatMenuRow(entry, index) {
  if (entry === "-") {
    const sep = el("div", "float-menu-sep");
    sep.setAttribute("role", "separator");
    return sep;
  }
  const item = Array.isArray(entry)
    ? { label: entry[0], run: entry[1] }
    : entry;
  const row = el("button", "float-menu-item");
  row.type = "button";
  row.setAttribute("role", "menuitem");
  row.style.setProperty("--i", String(index));
  if (item.icon) row.append(floatMenuChip(item));
  row.append(el("span", "float-menu-label", item.label));
  if (item.hint) row.append(el("kbd", "float-menu-hint", item.hint));
  row.disabled = !!item.disabled;
  row.onclick = () => {
    // Dismiss the menu first; the item may open another view, which must not be closed again.
    dismissFloatMenu();
    item.run();
    if (ov === "floatmenu") closeView(); // an item that only sends a command leaves the picture to close
  };
  return row;
}

function paintFloatMenu(at, entries, opts) {
  const menu = el("div", "float-menu");
  menu.setAttribute("role", "menu");
  menu.append(...entries.map(floatMenuRow));
  document.body.append(menu);
  floatMenuEl = menu;
  if (floatMenuAnchor) floatMenuAnchor.setAttribute("aria-expanded", "true");
  placeFloatMenu(menu, at, opts);
  document.addEventListener("pointerdown", onFloatMenuOutside, true);
  document.addEventListener("keydown", onFloatMenuKey, true);
  const first = menu.querySelector("button:not(:disabled)");
  if (first) first.focus({ preventScroll: true });
}

/* Shows the menu against the rectangle `at` (window pixels). `opts.anchor` is the button that opened it,
   `opts.align` ("start" or "end") and `opts.gap` place it below that rectangle. */
function showFloatMenu(at, entries, opts = {}) {
  closeFloatMenu();
  floatMenuAnchor = opts.anchor || null;
  if (ov) return paintFloatMenu(at, entries, opts); // another view is open: the menu goes over it
  if (!(S && S.active)) {
    openView("floatmenu"); // no page: nothing can cover the menu
    return paintFloatMenu(at, entries, opts);
  }
  // A page is showing: the menu appears over its picture once the sidebar has it. Until then the page is
  // still on screen, and would cover the menu.
  openView("floatmenu");
  window.__whenBackdrop(() => {
    if (ov === "floatmenu") paintFloatMenu(at, entries, opts);
  });
}

/* The view behind the menu: nothing of its own, just the picture of the page it floats over. */
function buildFloatMenuView(v) {
  v.replaceChildren();
}
