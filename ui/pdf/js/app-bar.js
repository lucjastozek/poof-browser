/* App shell: the toolbar and its menus (part of app.js). */
"use strict";

function openMenu(anchor, items) {
  document.querySelectorAll(".menu").forEach((m) => m.remove());
  const menu = el("div", "menu");
  menu.setAttribute("role", "menu");
  for (const item of items) {
    if (item === "sep") {
      menu.append(el("div", "menu-sep"));
      continue;
    }
    const b = el("button", "menu-item" + (item.on ? " on" : ""));
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.append(ic(item.icon || "file", 16), el("span", "", item.label));
    b.onclick = () => {
      menu.remove();
      item.run();
    };
    menu.append(b);
  }
  const r = anchor.getBoundingClientRect();
  menu.style.top = r.bottom + 6 + "px";
  menu.style.right = Math.max(8, innerWidth - r.right) + "px";
  $("layer").append(menu);
  const close = (e) => {
    if (e.type === "keydown" && e.key !== "Escape") return;
    if (e.type === "pointerdown" && menu.contains(e.target)) return;
    menu.remove();
    document.removeEventListener("pointerdown", close, true);
    document.removeEventListener("keydown", close, true);
  };
  setTimeout(() => {
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
  });
  menu.querySelector("button")?.focus();
}
const toolsMenu = (anchor) =>
  openMenu(
    anchor,
    PDF_TOOLS.map((t) => ({
      label: t.name,
      icon: t.icon,
      run: () => useToolOnDocument(t),
    })).concat([
      "sep",
      { label: "All tools", icon: "grid", run: () => showView("home") },
    ]),
  );

function renderBar() {
  const bar = $("bar");
  bar.replaceChildren();
  if (view === "viewer") return viewerBar(bar);
  const left = el("div", "bar-left");
  const brand = el("div", "brand");
  brand.append(ic("file", 18), el("span", "", "PDF"));
  left.append(brand);
  if (V.doc)
    left.append(
      btn(V.doc.name, "left", () => showView("viewer"), "ghost back-doc"),
    );
  const right = el("div", "bar-right");
  right.append(btn("Open PDF", "folder-open", openFromDisk, "small"));
  bar.append(left, el("div", "bar-mid"), right);
}

let pageInput;
let zoomSelect;
function viewerBar(bar) {
  bar.append(viewerLeft(), viewerMid(), viewerRight());
  syncZoomSelect();
}
function viewerLeft() {
  const left = el("div", "bar-left");
  const side = iconBtn(
    "sidebar-left",
    "Pages and outline",
    () => toggleSidePanel(),
    "toggle",
  );
  const name = el("button", "doc-name", V.doc.name);
  name.type = "button";
  name.title = V.doc.name + " — properties";
  name.onclick = showProperties;
  left.append(side, name);
  return left;
}
function viewerMid() {
  const mid = el("div", "bar-mid");
  pageInput = el("input", "field page-input");
  pageInput.value = V.current;
  pageInput.setAttribute("aria-label", "Page number");
  pageInput.onkeydown = (e) => {
    if (e.key === "Enter") goToPage(parseInt(pageInput.value, 10) || V.current);
    e.stopPropagation();
  };
  pageInput.onfocus = () => pageInput.select();
  pageInput.onblur = () => (pageInput.value = V.current);
  zoomSelect = el("select", "field zoom-select");
  zoomSelect.setAttribute("aria-label", "Zoom");
  [
    ["width", "Fit width"],
    ["page", "Fit page"],
    ...ZOOM_STEPS.map((z) => [String(z), Math.round(z * 100) + "%"]),
  ].forEach(([v, l]) => zoomSelect.append(new Option(l, v)));
  zoomSelect.onchange = () => {
    const v = zoomSelect.value;
    setZoom(v === "width" || v === "page" ? v : +v);
    zoomSelect.blur();
  };
  mid.append(
    iconBtn("up", "Previous page", () => goToPage(V.current - 1)),
    pageInput,
    el("span", "muted of", "/ " + V.doc.n),
    iconBtn("down", "Next page", () => goToPage(V.current + 1)),
    el("span", "sep"),
    iconBtn("minimize", "Zoom out", () => zoomBy(1 / 1.2)),
    zoomSelect,
    iconBtn("add", "Zoom in", () => zoomBy(1.2)),
    iconBtn(
      V.zoomMode === "width" ? "fullscreen" : "unfold-horizontal",
      "Toggle fit width / fit page",
      () => setZoom(V.zoomMode === "width" ? "page" : "width"),
    ),
  );
  return mid;
}
function viewerRight() {
  const right = el("div", "bar-right");
  const edit = btn(
    "Edit",
    "edit-2",
    () => setAnnotating(!Ann.active),
    "small" + (Ann.active ? " on" : ""),
  );
  edit.id = "editBtn";
  const tools = btn("Tools", "grid", () => toolsMenu(tools), "small");
  right.append(
    iconBtn("search", "Find (Ctrl+F)", openFind),
    edit,
    tools,
    iconBtn("download-2", "Download (Ctrl+S)", downloadDocument),
    moreButton(),
  );
  return right;
}
/* The overflow menu: view options, print, properties and opening another file. */
function moreButton() {
  const more = iconBtn("more-1", "More", () =>
    openMenu(more, [
      {
        label: "Rotate view left",
        icon: "anticlockwise",
        run: () => rotateView(-90),
      },
      {
        label: "Rotate view right",
        icon: "clockwise",
        run: () => rotateView(90),
      },
      {
        label: "Dark pages",
        icon: "moon",
        on: $("scroll").classList.contains("dark-pages"),
        run: () => $("scroll").classList.toggle("dark-pages"),
      },
      "sep",
      { label: "Print…", icon: "print", run: printDocument },
      {
        label: "Document properties",
        icon: "information",
        run: showProperties,
      },
      { label: "Open another PDF…", icon: "folder-open", run: openFromDisk },
    ]),
  );
  return more;
}
function syncZoomSelect() {
  if (!zoomSelect || view !== "viewer") return;
  const mode = V.zoomMode;
  zoomSelect.querySelector(".custom")?.remove();
  if (typeof mode === "string") return void (zoomSelect.value = mode);
  const match = ZOOM_STEPS.find((z) => Math.abs(z - mode) < 0.005);
  if (match) return void (zoomSelect.value = String(match));
  const o = new Option(Math.round(mode * 100) + "%", String(mode));
  o.className = "custom";
  zoomSelect.append(o);
  zoomSelect.value = String(mode);
}
V.on("page", (n) => {
  if (pageInput && document.activeElement !== pageInput) pageInput.value = n;
});
V.on("zoom", syncZoomSelect);
V.on("annotating", (on) => $("editBtn")?.classList.toggle("on", on));
V.on("doc", () => view === "viewer" && renderBar());
