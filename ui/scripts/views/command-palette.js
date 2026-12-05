/* ---------- command palette ----------
   The search for tabs, bookmarks, commands, visited sites and history. It opens as
   a panel over the page that is showing (the page is dimmed; see SNAPSHOT_VIEWS in core/views.js) or
   over the empty stage. Escape (dialog.js), a click on the dimmed area, or running an item closes it.
   Items come from palette-items.js. */

let palInput = null;
let palList = null;
let palItems = [];
let palSel = 0;
let palHistory = []; // history rows from the browser, searched alongside the tabs
let palTimer = 0;

function buildPalette(v) {
  const wrap = el("div", "pal-wrap");
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target === wrap) closeView();
  });
  const panel = el("div", "pal");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Search and commands");
  palInput = paletteInput();
  palList = el("div", "pal-list");
  palList.id = "pal-res";
  palList.setAttribute("role", "listbox");
  palList.setAttribute("aria-label", "Results");
  const field = el("div", "pal-field");
  field.append(ic("search", 18), palInput);
  panel.append(field, palList, paletteFoot());
  wrap.append(panel);
  v.replaceChildren(wrap);
  showPaletteHome();
  palInput.focus();
  requestAnimationFrame(() => palInput.focus());
}

function paletteInput() {
  const q = el("input", "pal-input");
  q.placeholder = "Search tabs, history, bookmarks and commands";
  q.spellcheck = false;
  q.setAttribute("aria-label", "Search tabs, history, bookmarks and commands");
  q.setAttribute("role", "combobox");
  q.setAttribute("aria-autocomplete", "list");
  q.setAttribute("aria-controls", "pal-res");
  q.setAttribute("aria-expanded", "false");
  q.addEventListener("input", onPaletteInput);
  q.addEventListener("keydown", onPaletteKey);
  return q;
}

function onPaletteInput() {
  const text = palInput.value.trim();
  if (text) showPaletteResults(text, false);
  else showPaletteHome();
  clearTimeout(palTimer);
  palTimer = setTimeout(
    () =>
      send({
        cmd: "list_history",
        query: text.startsWith(">") ? "" : text,
      }),
    80,
  );
}

/* Arrows move the selection and Enter runs it. Escape is left to dialog.js, which closes the view. */
function onPaletteKey(e) {
  const n = palItems.length;
  if (e.key === "ArrowDown" && n) {
    e.preventDefault();
    palSel = (palSel + 1) % n;
    paintPalette();
  } else if (e.key === "ArrowUp" && n) {
    e.preventDefault();
    palSel = (palSel - 1 + n) % n;
    paintPalette();
  } else if (e.key === "Enter" && palItems[palSel]) {
    palItems[palSel].run();
  }
}

/* Nothing is offered before the user types: the list holds a line of text instead. */
function showPaletteHome() {
  palItems = [];
  palSel = 0;
  paintPalette();
}

/* A new query selects the first result. When history arrives under the same query, the selected
   item stays selected if it is still listed. */
function showPaletteResults(text, keepSel) {
  const prev = palItems[palSel];
  palItems = searchItems(text, palHistory);
  const kept = keepSel && prev ? palItems.findIndex((i) => i.t === prev.t) : -1;
  palSel = Math.max(0, kept);
  paintPalette();
}

/* The browser sends the history rows that match; they join the results when they arrive. */
window.__paletteHistory = (rows) => {
  palHistory = rows;
  if (palInput && palInput.isConnected && palInput.value.trim())
    showPaletteResults(palInput.value.trim(), true);
};

/* Draws the list, with a heading before each group of items. With no items, a line says why. */
function paintPalette() {
  const rows = [];
  if (!palItems.length) {
    const typed = palInput.value.trim();
    rows.push(
      el(
        "p",
        "pal-empty",
        typed
          ? "Nothing matches “" + typed + "”."
          : "Type to search tabs, history and sites.",
      ),
    );
  }
  let group = null;
  palItems.forEach((it, i) => {
    if (it.group !== group) {
      group = it.group;
      const head = el("div", "pal-group", group);
      head.setAttribute("role", "presentation");
      rows.push(head);
    }
    rows.push(paletteRow(it, i));
  });
  palList.replaceChildren(...rows);
  palInput.setAttribute("aria-expanded", String(palItems.length > 0));
  if (palItems.length)
    palInput.setAttribute("aria-activedescendant", "pal-opt-" + palSel);
  else palInput.removeAttribute("aria-activedescendant");
  const cur = palList.querySelector("#pal-opt-" + palSel);
  if (cur) cur.scrollIntoView({ block: "nearest" });
}

function paletteRow(it, i) {
  const r = el("div", "pal-row" + (i === palSel ? " sel" : ""));
  r.id = "pal-opt-" + i;
  r.setAttribute("role", "option");
  r.setAttribute("aria-selected", String(i === palSel));
  if (it.fav) {
    r.append(icon(it.fav, true));
  } else {
    const w = el("span", "pal-ico");
    w.append(ic(it.ic, 15));
    r.append(w);
  }
  r.append(el("span", "pal-ttl", it.t), el("span", "pal-sub", it.sub));
  if (i === palSel) r.append(el("kbd", "pal-key", "Enter"));
  r.onclick = () => it.run();
  r.onmouseenter = () => {
    if (palSel === i) return;
    palSel = i;
    paintPalette();
  };
  return r;
}

function paletteFoot() {
  const foot = el("div", "pal-foot");
  foot.append(
    palHint("↑↓", "to move"),
    palHint("Enter", "to open"),
    palHint("Esc", "to close"),
  );
  return foot;
}

function palHint(key, label) {
  const s = el("span", "pal-hint");
  s.append(el("kbd", null, key), el("span", null, label));
  return s;
}

/* Ctrl+T and the New tab row: focus the search if it is already open, else open it. */
window.__focusNewTab = () => {
  if (palInput) palInput.focus();
};
