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
    fullscreenButton(),
  );
  return mid;
}
/* Full screen for the document (for presentations): the page fits the screen, and the zoom the user had
   comes back when leaving. The browser makes the window full screen when the page asks for it. */
let fullscreenBtn = null;
let zoomBeforeFullscreen = null;
function toggleFullscreen() {
  if (document.fullscreenElement)
    return void document.exitFullscreen().catch(() => {});
  document.documentElement
    .requestFullscreen()
    .catch(() => toast("Full screen is not available here."));
}
function fullscreenButton() {
  fullscreenBtn = iconBtn("fullscreen", "Full screen (F)", toggleFullscreen);
  syncFullscreenButton();
  return fullscreenBtn;
}
function syncFullscreenButton() {
  if (!fullscreenBtn) return;
  const on = !!document.fullscreenElement;
  const label = on ? "Leave full screen (F)" : "Full screen (F)";
  fullscreenBtn.title = label;
  fullscreenBtn.setAttribute("aria-label", label);
  fullscreenBtn.replaceChildren(ic(on ? "fullscreen-exit" : "fullscreen", 18));
}
/* In full screen the document is a slideshow. Only the page on show is visible, centred on the background:
   the other pages are hidden (see .pg in pdf.css), so not even their edges can be seen. */
let presentPage = 1;
let presentScroll = -1; // the scroll position the viewer last set itself
function showPresentPage(n) {
  if (!V.doc || !V.tops.length) return;
  presentPage = clamp(Math.round(n), 1, V.doc.n);
  const i = presentPage - 1;
  V.pages.forEach((p, k) => p.el.classList.toggle("shown", k === i));
  const box = scrollBox();
  const h = natural(V.pages[i]).h * V.scale;
  box.scrollTop = clamp(
    V.tops[i] + h / 2 - box.clientHeight / 2,
    0,
    Math.max(0, box.scrollHeight - box.clientHeight),
  );
  presentScroll = box.scrollTop;
  V.current = presentPage;
  V.emit("page", presentPage);
}
/* A scroll the viewer did not set (find, a link) shows the page it lands on. */
function presentFollow() {
  const box = scrollBox();
  if (Math.abs(box.scrollTop - presentScroll) < 2) return;
  showPresentPage(pageAt(box.scrollTop + box.clientHeight / 2) + 1);
}
function presentStep(dir) {
  if (!document.fullscreenElement || !V.doc) return;
  showPresentPage(presentPage + dir);
}
document.addEventListener("fullscreenchange", () => {
  const on = !!document.fullscreenElement;
  const box = scrollBox();
  if (on) {
    zoomBeforeFullscreen = V.zoomMode;
    box.classList.add("presenting");
    if (V.doc) {
      presentPage = 1;
      setZoom("page");
      showPresentPage(1);
    }
  } else {
    box.classList.remove("presenting");
    if (V.pages) V.pages.forEach((p) => p.el.classList.remove("shown"));
    if (zoomBeforeFullscreen != null) {
      if (V.doc) setZoom(zoomBeforeFullscreen);
      zoomBeforeFullscreen = null;
    }
  }
  syncFullscreenButton();
});
/* A click on the page goes to the next page, except on links, form fields and text being selected. */
$("scroll").addEventListener("click", (e) => {
  if (!document.fullscreenElement || !V.doc) return;
  if (typeof Ann !== "undefined" && Ann.active) return;
  if (e.target.closest?.("a,button,input,select,textarea,.fw,.links")) return;
  const selection = window.getSelection?.();
  if (selection && !selection.isCollapsed) return;
  presentStep(1);
});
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
