/* Editing layer: mode, toolbar and keys. Part of annotate.js. */
"use strict";

/* ---------- mode and toolbar ---------- */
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
const toolBtn = (id, icon, label, hint) => {
  const b = el("button", "tl");
  b.type = "button";
  b.dataset.tip = hint || label;
  b.setAttribute("aria-label", hint || label);
  b.dataset.tool = id;
  b.append(ic(icon, 18));
  b.onclick = () => setTool(id);
  return b;
};
const actionBtn = (icon, label, hint, fn) => {
  const b = toolBtn("", icon, label, hint);
  delete b.dataset.tool;
  b.onclick = fn;
  return b;
};
const group = (label, ...kids) => {
  const g = el("div", "grp");
  g.append(el("span", "grp-label", label), ...kids);
  return g;
};
function buildAnnBar() {
  const bar = $("annbar");
  bar.replaceChildren();
  const top = el("div", "ann-row");
  const tip = (b, t) => ((b.dataset.tip = t), b.removeAttribute("title"), b);
  const [text, ...drawTools] = ADD_TOOLS.map(([id, icon, label, hint]) =>
    toolBtn(id, icon, label, hint),
  );
  top.append(
    group(
      "Add",
      text,
      actionBtn("pic", "Image", "Add image", addImageFromFile),
      actionBtn("signature", "Signature", "Add signature", openSignDialog),
      ...drawTools,
      el("span", "sep"),
      ...SHAPE_TOOLS.map(([id, icon, label]) => toolBtn(id, icon, "", label)),
    ),
    el("span", "sep"),
    group(
      "Edit",
      toolBtn("select", "cursor", "Select", "Select, move and resize"),
      toolBtn("edittext", "edit-3", "Edit text", "Edit text in the page"),
      toolBtn(
        "editimage",
        "image-edit",
        "Edit images",
        "Replace or remove images in the page",
      ),
    ),
    el("span", "sep"),
    group(
      "Redact",
      toolBtn("redact", "eye-close", "Redact", "Mark areas to remove for good"),
      actionBtn("search", "Find", "Find text to redact", openRedactFind),
    ),
    el("span", "grow"),
    tip(iconBtn("back-2", "Undo", undo, "tl"), "Undo (Ctrl+Z)"),
    tip(iconBtn("forward-2", "Redo", redo, "tl"), "Redo (Ctrl+Y)"),
    tip(
      iconBtn("delete-2", "Delete", removeSelected, "tl del"),
      "Delete selected (Del)",
    ),
    el("span", "sep"),
    btn("Done", null, finishEditing, "small ghost"),
    btn("Save", "download-2", saveEdited, "primary small"),
  );

  const props = el("div", "ann-row props-row");
  const hint = el("span", "ann-hint muted");
  hint.id = "annHint";
  const colors = el("div", "swatches");
  SWATCHES.forEach((c) => {
    const sw = el("button", "swatch");
    sw.type = "button";
    sw.style.background = c;
    sw.title = c;
    sw.setAttribute("aria-label", "Color " + c);
    sw.onclick = () => setColor(c);
    sw.dataset.color = c;
    colors.append(sw);
  });
  const custom = el("input", "swatch-custom");
  custom.type = "color";
  custom.title = "Custom color";
  custom.oninput = () => setColor(custom.value);
  colors.append(custom);
  const colorBox = el("div", "pgrp");
  colorBox.dataset.for = "color";
  colorBox.append(el("span", "grp-label", "Color"), colors);

  const font = el("select", "field mini font-pick");
  font.id = "annFont";
  FONTS.forEach(([name]) => {
    const o = new Option(name, name);
    o.style.fontFamily = `"${name}"`;
    font.append(o);
  });
  font.title = "Font";
  font.onchange = () => setFont(font.value);
  const size = el("select", "field mini");
  [8, 10, 12, 14, 16, 20, 24, 32, 48, 72].forEach((n) =>
    size.append(new Option(n + " pt", n)),
  );
  size.title = "Text size";
  size.id = "annSize";
  size.onchange = () => setSize(+size.value);
  const bold = iconBtn("", "Bold", () => toggleStyle("bold"), "txt sty");
  bold.dataset.style = "bold";
  bold.replaceChildren(el("b", "", "B"));
  const italic = iconBtn("", "Italic", () => toggleStyle("italic"), "txt sty");
  italic.dataset.style = "italic";
  italic.replaceChildren(el("i", "", "I"));
  const textBox = el("div", "pgrp");
  textBox.dataset.for = "text";
  textBox.append(el("span", "grp-label", "Font"), font, size, bold, italic);

  const width = el("select", "field mini");
  [1, 2, 3, 5, 8].forEach((w) => width.append(new Option(w + " px", w)));
  width.title = "Line width";
  width.id = "annWidth";
  width.onchange = () => setWidth(+width.value);
  const strokeBox = el("div", "pgrp");
  strokeBox.dataset.for = "stroke";
  strokeBox.append(el("span", "grp-label", "Line"), width);

  const imageBox = el("div", "pgrp");
  imageBox.dataset.for = "image";
  const replace = btn(
    "Replace image",
    "transfer-horizontal",
    replacePicked,
    "small",
  );
  const remove = btn("Remove image", "delete-2", removePicked, "small");
  replace.id = "annReplace";
  remove.id = "annRemove";
  imageBox.append(replace, remove);

  props.append(hint, colorBox, textBox, strokeBox, imageBox);
  bar.append(top, props);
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
