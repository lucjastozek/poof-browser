/* Editing layer: text boxes and editing the text already in the page. Part of annotate.js. */
"use strict";

/* ---------- text ---------- */
function startText(page, pt) {
  snapshot();
  const item = {
    id: Ann.nextId++,
    type: "text",
    page,
    x: pt.x,
    y: pt.y - Ann.size * 0.6,
    text: "",
    size: Ann.size,
    color: Ann.color,
    font: Ann.font,
    bold: Ann.bold,
    italic: Ann.italic,
  };
  Ann.items.push(item);
  editText(item);
}
function onDouble(e) {
  const hit = e.target.closest?.("[data-id]");
  const item = hit && Ann.items.find((i) => i.id === +hit.dataset.id);
  if (Ann.active && item && (item.type === "text" || item.type === "replace"))
    editText(item, true);
}
/* `existing`: an item that was already placed, so this edit needs its own undo step. */
function editText(item, existing = false) {
  const p = V.pages[item.page - 1];
  const area = el("textarea", "ann-text");
  const s = V.scale;
  const replacing = item.type === "replace";
  const before = item.text;
  if (existing) snapshot();
  area.value = item.text;
  const top = replacing ? item.base - item.size * TEXT_BASELINE : item.y;
  area.style.cssText = `left:${item.x * s}px;top:${top * s}px;font:${fontShorthand(item, item.size * s)};color:${item.color};line-height:${LINE_HEIGHT}`;
  if (replacing) area.style.background = item.bg;
  area.spellcheck = false;
  item.editing = true;
  draw(item.page);
  const fit = () => {
    area.style.height = "auto";
    area.style.width = "auto";
    area.rows = Math.max(1, area.value.split("\n").length);
    area.cols = Math.max(2, ...area.value.split("\n").map((l) => l.length + 1));
  };
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    item.editing = false;
    item.text = replacing
      ? area.value.replace(/\n/g, " ")
      : area.value.replace(/\s+$/, "");
    area.remove();
    if (replacing && item.fresh && item.text === item.orig) {
      Ann.items = Ann.items.filter((i) => i !== item); // nothing was changed
      Ann.past.pop();
    } else if (!replacing && !item.text) {
      Ann.items = Ann.items.filter((i) => i !== item);
      Ann.past.pop();
    } else {
      if (existing && item.text === before) Ann.past.pop();
      delete item.fresh;
      Ann.sel = item.id;
    }
    draw(item.page);
    refreshBar();
    setTool("select");
  };
  area.oninput = fit;
  area.onblur = done;
  area.onkeydown = (e) => {
    e.stopPropagation();
    if (
      e.key === "Escape" ||
      (e.key === "Enter" &&
        (e.ctrlKey || e.metaKey || (replacing && !e.shiftKey)))
    ) {
      e.preventDefault();
      done();
    }
  };
  p.el.append(area);
  fit();
  setTimeout(() => (area.focus(), area.select()), 0);
}

/* ---------- editing existing text ---------- */
/* Text runs of a page in page units: [{x, base, w, size, text, font}], upright text only. */
async function ensureRuns(p) {
  if (p.runs || p.runsBusy || !V.doc) return;
  p.runsBusy = true;
  const doc = V.doc;
  try {
    const page = await doc.pdf.getPage(p.num);
    const viewport = page.getViewport({ scale: 1, rotation: page.rotate });
    const content = await page.getTextContent();
    p.runs = buildRuns(content.items, viewport, page);
  } catch (e) {
    console.warn("text runs failed", e);
    p.runs = [];
  }
  p.runsBusy = false;
  if (V.doc !== doc) p.runs = null;
}
function buildRuns(items, viewport, page) {
  const runs = [];
  let cur = null;
  if (viewport.rotation !== 0) return runs;
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    const [a, b, , , e, f] = it.transform;
    const size = Math.hypot(a, b);
    if (!size || Math.abs(b) > 0.01 * size) {
      cur = null;
      continue;
    }
    const [x, base] = viewport.convertToViewportPoint(e, f);
    const gap = cur ? x - (cur.x + cur.w) : 0;
    if (
      cur &&
      cur.fontName === it.fontName &&
      Math.abs(cur.base - base) < 0.6 &&
      Math.abs(cur.size - size) < 0.3 &&
      gap > -size * 0.3 &&
      gap < size * 0.6
    ) {
      cur.text += it.str;
      cur.w = x + it.width - cur.x;
    } else
      runs.push(
        (cur = {
          x,
          base,
          w: it.width,
          size,
          text: it.str,
          fontName: it.fontName,
        }),
      );
  }
  return runs
    .filter((r) => r.text.trim())
    .map((r) => ({ ...r, ...fontTraits(page, r.fontName) }));
}
function fontTraits(page, name) {
  let f = null;
  try {
    if (page.commonObjs.has(name)) f = page.commonObjs.get(name);
  } catch (_) {}
  const n = String((f && f.name) || "")
    .replace(/^[A-Z]{6}\+/, "")
    .replace(/[-_,]/g, " ")
    .toLowerCase();
  const mono = !!(f && f.isMonospace) || /mono|courier|consolas/.test(n);
  const serif =
    !mono &&
    ((f && f.isSerifFont) ||
      /times|serif|georgia|garamond|minion|cambria/.test(n)) &&
    !/sans/.test(n);
  const hit = FONT_RULES.find(([re]) => re.test(n));
  return {
    font: hit ? hit[1] : mono ? "Cousine" : serif ? "Tinos" : "Arimo",
    bold: !!(f && f.bold) || /bold|black|heavy/.test(n),
    italic: !!(f && f.italic) || /italic|oblique/.test(n),
  };
}
const runBox = (r) => ({
  x: r.x,
  y: r.base - r.size * 0.86,
  w: r.w,
  h: r.size * 1.1,
});
const inBox = (b, pt) =>
  pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h;
/* The already-edited text or the original run under a point. */
function targetAt(page, pt) {
  const done = [...Ann.items]
    .reverse()
    .find((i) => i.type === "replace" && i.page === page && inBox(i, pt));
  if (done) return { done };
  const run = V.pages[page - 1].runs?.find((r) => inBox(runBox(r), pt));
  return run ? { run } : null;
}
function hoverText(e) {
  const svg = e.currentTarget;
  const page = +svg.dataset.page;
  const p = V.pages[page - 1];
  ensureRuns(p);
  const t = targetAt(page, pagePoint(e, svg));
  const run = t ? t.run || t.done : null;
  if (run === Ann.hover?.run) return;
  const old = Ann.hover;
  Ann.hover = run ? { page, run } : null;
  if (old) draw(old.page);
  draw(page);
}
function pickText(page, pt) {
  const p = V.pages[page - 1];
  const t = targetAt(page, pt);
  if (t && t.done) return editText(t.done, true);
  if (!t)
    return toast(
      p.runs
        ? "There’s no editable text here. Scanned pages have none."
        : "Reading the page’s text… try again in a moment.",
    );
  const { run } = t;
  const colors = sampleColors(p, run);
  snapshot();
  const box = runBox(run);
  const item = {
    id: Ann.nextId++,
    type: "replace",
    page,
    ...box,
    base: run.base,
    size: run.size,
    text: run.text,
    orig: run.text,
    color: colors.text,
    bg: colors.bg,
    font: run.font,
    bold: run.bold,
    italic: run.italic,
    fresh: true,
  };
  item.editing = true;
  Ann.items.push(item);
  Ann.hover = null;
  editText(item);
}
/* Background and ink colours of a run, read from the rendered page. */
function sampleColors(p, run, box = runBox(run)) {
  const fallback = { text: "#000000", bg: "#ffffff" };
  const canvas = p.el.querySelector("canvas");
  if (!canvas) return fallback;
  const k = canvas.width / p.w;
  const x0 = Math.max(0, Math.floor(box.x * k));
  const y0 = Math.max(0, Math.floor(box.y * k));
  const w = Math.min(canvas.width - x0, Math.ceil(box.w * k));
  const h = Math.min(canvas.height - y0, Math.ceil(box.h * k));
  if (w < 2 || h < 2) return fallback;
  const d = canvas.getContext("2d").getImageData(x0, y0, w, h).data;
  const px = (x, y) => (y * w + x) * 4;
  const counts = new Map();
  const ring = (x, y) => {
    const i = px(x, y);
    const key = (d[i] >> 3) * 1024 + (d[i + 1] >> 3) * 32 + (d[i + 2] >> 3);
    const c = counts.get(key) || { n: 0, r: d[i], g: d[i + 1], b: d[i + 2] };
    c.n++;
    counts.set(key, c);
  };
  for (let x = 0; x < w; x++) (ring(x, 0), ring(x, h - 1));
  for (let y = 0; y < h; y++) (ring(0, y), ring(w - 1, y));
  const bg = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  let far = 0;
  let ink = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    const dist =
      (d[i] - bg.r) ** 2 + (d[i + 1] - bg.g) ** 2 + (d[i + 2] - bg.b) ** 2;
    if (dist > far) ((far = dist), (ink = [d[i], d[i + 1], d[i + 2]]));
  }
  const hex = (c) =>
    "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  return {
    bg: hex([bg.r, bg.g, bg.b]),
    text: far < 40 * 40 ? "#000000" : hex(ink),
  };
}
