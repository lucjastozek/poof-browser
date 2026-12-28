/* Fillable forms. An input layer sits over each page; Tab, Shift+Tab and Enter move between
   fields, across pages too; required fields are marked until filled; and the values are written
   into the saved file (see applyForms, called from exportAnnotated). */
"use strict";

const Forms = {
  pages: new Map(), // page number -> widgets in reading order
  names: new Map(), // field name -> {kind, req, ro}
  values: new Map(), // field name -> value
  touched: new Set(),
  order: [], // the tab sequence over the whole document
  dirty: false,
  has: false,
  token: 0,
  bar: null,
};

const formEmpty = (name) => {
  const v = Forms.values.get(name);
  return Forms.names.get(name)?.kind === "check"
    ? !v
    : v == null || v === "" || (Array.isArray(v) && !v.length);
};

/* Reading order: rows from the top, left to right inside a row. */
function rowSort(list) {
  const sorted = [...list].sort(
    (a, b) => b.rect[3] - a.rect[3] || a.rect[0] - b.rect[0],
  );
  const rows = [];
  for (const w of sorted) {
    const row = rows.find((r) => Math.abs(r.top - w.rect[3]) <= 4);
    if (row) row.items.push(w);
    else rows.push({ top: w.rect[3], items: [w] });
  }
  return rows.flatMap((r) => r.items.sort((a, b) => a.rect[0] - b.rect[0]));
}

function initialValue(a, kind) {
  const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue;
  if (kind === "check") return !!v && v !== "Off";
  if (kind === "radio") return v && v !== "Off" ? String(v) : "";
  return v == null ? "" : String(v);
}

/* Field kind of a widget annotation, or null for push buttons and types the tools do not handle. */
function widgetKind(a) {
  if (a.fieldType === "Tx") return "text";
  if (a.fieldType === "Ch") return a.combo ? "select" : "list";
  if (a.fieldType !== "Btn" || a.pushButton) return null;
  return a.radioButton ? "radio" : "check";
}

function widgetRecord(a, num, kind) {
  const [x1, y1, x2, y2] = a.rect;
  const flags = a.fieldFlags || 0;
  return {
    id: a.id || `${num}:${a.fieldName}:${x1}:${y1}`,
    name: a.fieldName,
    kind,
    page: num,
    rect: [
      Math.min(x1, x2),
      Math.min(y1, y2),
      Math.max(x1, x2),
      Math.max(y1, y2),
    ],
    req: !!(flags & 2),
    ro: !!a.readOnly || !!(flags & 1),
    multi: !!a.multiLine,
    pw: !!(flags & 8192),
    maxLen: a.maxLen || 0,
    opts: a.options || [],
    on: String(a.buttonValue ?? a.exportValue ?? a.id),
    fs: a.defaultAppearanceData?.fontSize || 0,
    label: a.alternativeText || a.fieldName,
    init: initialValue(a, kind),
  };
}

/* Records a widget's field once per name; a field with several widgets is required if any is. */
function registerField(w) {
  const m = Forms.names.get(w.name);
  if (m) {
    m.req ||= w.req;
    m.ro &&= w.ro;
  } else Forms.names.set(w.name, { kind: w.kind, req: w.req, ro: w.ro });
  if (!Forms.values.has(w.name)) Forms.values.set(w.name, w.init);
}

async function widgetsOf(num) {
  if (Forms.pages.has(num)) return Forms.pages.get(num);
  const page = await V.doc.pdf.getPage(num);
  const annots = await page.getAnnotations({ intent: "display" });
  const list = [];
  for (const a of annots) {
    if (a.subtype !== "Widget" || a.hidden || !a.fieldName) continue;
    const kind = widgetKind(a);
    if (kind) list.push(widgetRecord(a, num, kind));
  }
  const sorted = rowSort(list);
  Forms.pages.set(num, sorted);
  for (const w of sorted) registerField(w);
  return sorted;
}

V.on("doc", async (doc) => {
  const token = ++Forms.token;
  Object.assign(Forms, {
    pages: new Map(),
    names: new Map(),
    values: new Map(),
    touched: new Set(),
    order: [],
    dirty: false,
    has: false,
  });
  if (Forms.bar) Forms.bar.hidden = true;
  let fields = null;
  try {
    fields = await doc.pdf.getFieldObjects();
  } catch (_) {}
  if (!fields || !Object.keys(fields).length || V.doc !== doc) return;
  Forms.has = true;
  // Forms are short; reading every page's fields up front makes Tab work across pages.
  for (let i = 1; i <= Math.min(doc.n, 300); i++) {
    if (Forms.token !== token || V.doc !== doc) return;
    await widgetsOf(i);
    if (i % 8 === 0) await frame();
  }
  if (!Forms.names.size) {
    Forms.has = false;
    return;
  }
  const seen = new Set();
  Forms.order = [...Forms.pages.keys()]
    .sort((a, b) => a - b)
    .flatMap((n) => Forms.pages.get(n))
    .filter((w) => {
      if (w.ro) return false;
      if (w.kind !== "radio") return true;
      if (seen.has(w.name)) return false; // a radio group is one stop
      seen.add(w.name);
      return true;
    });
  showFormBar();
  rerenderAll(); // pages drawn before the fields were known get their layer
});

async function buildForms(num, viewport) {
  if (!Forms.has) return null;
  const list = await widgetsOf(num);
  if (!list.length) return null;
  const layer = el("div", "forms");
  for (const w of list) {
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(w.rect);
    const box = el("div", "fw " + w.kind);
    Object.assign(box.style, {
      left: Math.min(x1, x2) + "px",
      top: Math.min(y1, y2) + "px",
      width: Math.abs(x2 - x1) + "px",
      height: Math.abs(y2 - y1) + "px",
    });
    box.dataset.fid = w.id;
    box.dataset.name = w.name;
    box.dataset.on = w.on;
    box.classList.toggle("req", w.req);
    box.classList.toggle("empty", formEmpty(w.name));
    const c = control(w, Math.abs(y2 - y1));
    box.__ctl = c;
    box.append(c);
    layer.append(box);
  }
  return layer;
}

function control(w, heightPx) {
  const value = Forms.values.get(w.name);
  const c =
    w.kind === "text"
      ? textControl(w, value, heightPx)
      : w.kind === "check" || w.kind === "radio"
        ? toggleControl(w, value)
        : choiceControl(w, value, heightPx);
  c.disabled = w.ro;
  c.dataset.fid = w.id;
  c.setAttribute("aria-label", w.label);
  if (w.req) c.setAttribute("aria-required", "true");
  c.title = w.label + (w.req ? " (required)" : "");
  c.onkeydown = (e) => onFieldKey(e, w);
  return c;
}

function textControl(w, value, heightPx) {
  const c = document.createElement(w.multi ? "textarea" : "input");
  if (!w.multi) c.type = w.pw ? "password" : "text";
  c.value = value ?? "";
  if (w.maxLen) c.maxLength = w.maxLen;
  c.spellcheck = false;
  c.autocomplete = "off";
  const fs =
    w.fs > 0
      ? w.fs * V.scale
      : Math.min(heightPx * 0.62, (w.multi ? 12 : 16) * V.scale);
  c.style.fontSize = Math.max(8, fs) + "px";
  c.oninput = () => setFormValue(w.name, c.value, c);
  return c;
}

function toggleControl(w, value) {
  const c = document.createElement("input");
  c.type = w.kind === "check" ? "checkbox" : "radio";
  if (w.kind === "radio") c.name = "r:" + w.name;
  c.checked = w.kind === "check" ? !!value : value === w.on;
  c.onchange = () => {
    if (w.kind === "check") setFormValue(w.name, c.checked, c);
    else if (c.checked) setFormValue(w.name, w.on, c);
  };
  return c;
}

function choiceControl(w, value, heightPx) {
  const c = document.createElement("select");
  if (w.kind === "list") c.size = Math.max(2, Math.min(w.opts.length, 6));
  if (w.kind === "select") c.append(new Option("", ""));
  for (const o of w.opts) {
    const exp = typeof o === "string" ? o : (o.exportValue ?? o.displayValue);
    const shown = typeof o === "string" ? o : (o.displayValue ?? exp);
    c.append(new Option(shown, exp));
  }
  c.value = value ?? "";
  c.style.fontSize =
    Math.max(8, Math.min(heightPx * 0.6, 14 * V.scale)) + "px";
  c.onchange = () => setFormValue(w.name, c.value, c);
  return c;
}

function setFormValue(name, value, from) {
  Forms.values.set(name, value);
  Forms.touched.add(name);
  Forms.dirty = true;
  document.querySelectorAll(".fw").forEach((box) => {
    if (box.dataset.name !== name) return;
    const c = box.__ctl;
    if (c !== from) {
      if (c.type === "checkbox") c.checked = !!value;
      else if (c.type === "radio") c.checked = value === box.dataset.on;
      else c.value = value ?? "";
    }
    box.classList.toggle("empty", formEmpty(name));
  });
  updateFormBar();
}

/* Back to the values the file came with (used when edits are discarded). */
function resetForms() {
  for (const list of Forms.pages.values())
    for (const w of list) Forms.values.set(w.name, w.init);
  Forms.touched.clear();
  Forms.dirty = false;
  rerenderAll();
  updateFormBar();
}

/* Writes the values the person typed into the pdf-lib copy that is about to be saved. */
function applyForms(lib) {
  if (!Forms.touched.size) return 0;
  let form;
  try {
    form = lib.getForm();
  } catch (_) {
    return 0;
  }
  let n = 0;
  for (const name of Forms.touched) {
    const v = Forms.values.get(name);
    let f;
    try {
      f = form.getField(name);
    } catch (_) {
      continue;
    }
    try {
      if (f instanceof PDFLib.PDFTextField)
        f.setText(v ? String(v) : undefined);
      else if (f instanceof PDFLib.PDFCheckBox) v ? f.check() : f.uncheck();
      else if (f instanceof PDFLib.PDFRadioGroup)
        v ? f.select(String(v)) : f.clear();
      else if (
        f instanceof PDFLib.PDFDropdown ||
        f instanceof PDFLib.PDFOptionList
      )
        v ? f.select(String(v)) : f.clear();
      else continue;
      n++;
    } catch (e) {
      console.warn("form field skipped:", name, e);
    }
  }
  return n;
}
