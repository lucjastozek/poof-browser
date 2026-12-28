/* Editing layer: mode, toolbar and keys. Part of annotate.js. */
"use strict";

function setAnnotating(on) {
  if (on) loadEditorFonts();
  if (on && V.rotation) rotateView(-V.rotation);
  Ann.active = on;
  $("scroll").classList.toggle("annotating", on);
  $("annbar").hidden = !on;
  if (on) buildAnnBar();
  else Ann.sel = null;
  drawAll();
  V.emit("annotating", on);
}
function setTool(t) {
  Ann.tool = t;
  Ann.hover = null;
  $("scroll").dataset.tool = t;
  if (t !== "select") Ann.sel = null;
  if (t !== "editimage") Ann.pickImg = null;
  if (t === "edittext") V.pages.forEach((p) => p.rendered && ensureRuns(p));
  if (t === "editimage") V.pages.forEach((p) => p.rendered && ensureImages(p));
  drawAll();
  refreshBar();
}
/* Which property controls apply: to the selected item, or to what the current tool will create. */
function propKind() {
  const s = selected();
  if (s)
    return TEXT_KINDS.includes(s.type)
      ? "text"
      : s.type === "highlight"
        ? "color"
        : s.type === "image" || s.type === "cover"
          ? ""
          : "stroke";
  return (
    {
      text: "text",
      edittext: "",
      editimage: "image",
      highlight: "color",
      redact: "color",
      draw: "stroke",
      rect: "stroke",
      ellipse: "stroke",
      line: "stroke",
      arrow: "stroke",
    }[Ann.tool] || ""
  );
}
function refreshBar() {
  const bar = $("annbar");
  if (bar.hidden) return;
  bar
    .querySelectorAll("[data-tool]")
    .forEach((b) => b.classList.toggle("on", b.dataset.tool === Ann.tool));
  const s = selected();
  const kind = propKind();
  const show = {
    color: ["color", "text", "stroke"].includes(kind),
    text: kind === "text",
    stroke: kind === "stroke",
    image: kind === "image",
  };
  bar
    .querySelectorAll("[data-for]")
    .forEach((n) => (n.hidden = !show[n.dataset.for]));
  const hint = $("annHint");
  hint.hidden =
    Object.values(show).some(Boolean) && !(Ann.tool === "edittext" && !s);
  hint.textContent = s
    ? TEXT_KINDS.includes(s.type)
      ? "Double-click to change the words."
      : "Drag to move. Press Delete to remove."
    : HINTS[Ann.tool] || "";
  if (Ann.tool === "editimage" && !Ann.pickImg) $("annHint").hidden = false;
  const color = s
    ? s.color
    : Ann.tool === "redact"
      ? Ann.redactColor
      : Ann.color;
  bar
    .querySelectorAll("[data-color]")
    .forEach((b) => b.classList.toggle("on", b.dataset.color === color));
  $("annWidth").value = String(s && s.width ? s.width : Ann.width);
  const size = $("annSize");
  const want = s && s.size ? s.size : Ann.size;
  if (![...size.options].some((o) => +o.value === Math.round(want)))
    size.append(new Option(Math.round(want) + " pt", Math.round(want)));
  size.value = String(Math.round(want));
  $("annFont").value = (s && s.font) || Ann.font;
  const src = s && TEXT_KINDS.includes(s.type) ? s : Ann;
  bar
    .querySelectorAll("[data-style]")
    .forEach((b) => b.classList.toggle("on", !!src[b.dataset.style]));
  $("annReplace").disabled = $("annRemove").disabled = !Ann.pickImg;
  bar.querySelector(".del").disabled = !s;
}
function setFont(name) {
  const s = selected();
  if (s && TEXT_KINDS.includes(s.type)) {
    snapshot();
    s.font = name;
    draw(s.page);
  } else Ann.font = name;
  refreshBar();
}
function toggleStyle(key) {
  const s = selected();
  if (s && TEXT_KINDS.includes(s.type)) {
    snapshot();
    s[key] = !s[key];
    draw(s.page);
  } else Ann[key] = !Ann[key];
  refreshBar();
}
function setColor(c) {
  const s = selected();
  if (s) {
    snapshot();
    s.color = c;
    draw(s.page);
  } else if (Ann.tool === "redact") Ann.redactColor = c;
  else Ann.color = c;
  refreshBar();
}
function setWidth(w) {
  const s = selected();
  if (s && s.width) {
    snapshot();
    s.width = w;
    draw(s.page);
  } else Ann.width = w;
}
function setSize(n) {
  const s = selected();
  if (s && TEXT_KINDS.includes(s.type)) {
    snapshot();
    s.size = n;
    draw(s.page);
  } else Ann.size = n;
}

function onAnnotationKey(e) {
  if (!Ann.active) return false;
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !typing && e.key.toLowerCase() === "z")
    (e.shiftKey ? redo : undo)();
  else if (mod && !typing && e.key.toLowerCase() === "y") redo();
  else if (!typing && (e.key === "Delete" || e.key === "Backspace"))
    (Ann.pickImg ? removePicked : removeSelected)();
  else if (e.key === "Escape" && !typing) {
    if (Ann.sel != null || Ann.tool !== "select") {
      Ann.sel = null;
      setTool("select");
    } else return false;
  } else return false;
  e.preventDefault();
  return true;
}
V.on(
  "rendered",
  (p) =>
    Ann.active &&
    (Ann.tool === "edittext"
      ? ensureRuns(p)
      : Ann.tool === "editimage" && ensureImages(p)),
);
V.on("sizes", () =>
  V.pages.forEach((p) => p.svg?.setAttribute("viewBox", `0 0 ${p.w} ${p.h}`)),
);
V.on("zoom", () => Ann.active && selected() && draw(selected().page));
V.on("doc", () => {
  Ann.items = [];
  Ann.imgs.clear();
  Ann.past = [];
  Ann.future = [];
  Ann.sel = null;
  Ann.pickImg = null;
  if (Ann.active) setAnnotating(false);
});
