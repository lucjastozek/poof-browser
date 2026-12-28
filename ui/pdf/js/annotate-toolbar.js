/* Editing layer: builds the toolbar and its property controls (part of annotate.js). */
"use strict";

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
