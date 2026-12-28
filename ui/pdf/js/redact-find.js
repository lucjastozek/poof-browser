/* Redaction: finding text to mark (part of redact.js). */
"use strict";

const REDACT_PRESETS = [
  ["email", "Email addresses", "[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}"],
  ["phone", "Phone numbers", "\\+?\\d[\\d\\s().-]{7,}\\d"],
  [
    "number",
    "Long numbers (IDs, cards)",
    "\\b\\d{9,}\\b|\\b(?:\\d[ -]?){12,19}\\b",
  ],
];
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/* The box of a piece of an item's text (chars a..b of len) in page points, top-left origin. */
function itemPartBox(it, viewport, a = 0, b = it.str.length) {
  const [m0, m1, m2, m3, e, f] = it.transform;
  const size = Math.hypot(m0, m1) || 1;
  const dir = [m0 / size, m1 / size];
  const up = [m2 / (Math.hypot(m2, m3) || 1), m3 / (Math.hypot(m2, m3) || 1)];
  const len = Math.max(it.str.length, 1);
  const w = it.width || size * len * 0.5;
  const x0 = (w * a) / len,
    x1 = (w * b) / len;
  const h = Math.hypot(m2, m3) || size;
  const corners = [
    [x0, -h * 0.22],
    [x1, -h * 0.22],
    [x1, h * 0.92],
    [x0, h * 0.92],
  ].map(([along, rise]) =>
    viewport.convertToViewportPoint(
      e + dir[0] * along + up[0] * rise,
      f + dir[1] * along + up[1] * rise,
    ),
  );
  const xs = corners.map((c) => c[0]),
    ys = corners.map((c) => c[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

/* Text of a page as one string, with the range each text item occupies in it. */
function pageText(content) {
  let full = "";
  const spans = []; // [start, end, item] in `full`
  for (const it of content.items) {
    if (typeof it.str !== "string") continue;
    spans.push([full.length, full.length + it.str.length, it]);
    full += it.str + (it.hasEOL ? "\n" : "");
  }
  return { full, spans };
}

/* Boxes covering the characters [start, end) of a page's text. */
function matchBoxes(spans, viewport, start, end) {
  const parts = [];
  for (const [s, e, it] of spans) {
    if (e <= start || s >= end || !it.str.trim()) continue;
    parts.push(
      itemPartBox(
        it,
        viewport,
        Math.max(0, start - s),
        Math.min(it.str.length, end - s),
      ),
    );
  }
  return mergeLineBoxes(parts);
}

/* Pieces that sit on one line become one box. */
function mergeLineBoxes(parts) {
  const out = [];
  let cur = null;
  for (const p of parts) {
    if (
      cur &&
      Math.abs(p.y + p.h / 2 - (cur.y + cur.h / 2)) < Math.max(p.h, cur.h) * 0.6
    ) {
      const x = Math.min(cur.x, p.x);
      const y = Math.min(cur.y, p.y);
      cur = {
        x,
        y,
        w: Math.max(cur.x + cur.w, p.x + p.w) - x,
        h: Math.max(cur.y + cur.h, p.y + p.h) - y,
      };
    } else {
      if (cur) out.push(cur);
      cur = { ...p };
    }
  }
  if (cur) out.push(cur);
  return out;
}

/* Rectangles (page points) of every match of `re` in the document. */
async function findTextRects(re, onPage) {
  const out = [];
  const pdf = V.doc.pdf;
  for (let num = 1; num <= V.doc.n; num++) {
    onPage && onPage(num);
    const page = await pdf.getPage(num);
    const viewport = page.getViewport({ scale: 1 });
    const { full, spans } = pageText(await page.getTextContent());
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(full))) {
      if (!m[0].length) {
        re.lastIndex++;
        continue;
      }
      for (const box of matchBoxes(
        spans,
        viewport,
        m.index,
        m.index + m[0].length,
      ))
        out.push({ page: num, ...box });
    }
  }
  // A little room around every box, so no edge of a letter is left showing.
  return out.map((r) => ({
    ...r,
    x: r.x - 1.5,
    y: r.y - 1.5,
    w: r.w + 3,
    h: r.h + 3,
  }));
}

/* Adds a redact mark over each found rectangle and reports the count. */
function markFound(found) {
  snapshot();
  for (const r of found)
    Ann.items.push({
      id: Ann.nextId++,
      type: "redact",
      page: r.page,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      color: "#000000",
      width: 1,
    });
  drawAll();
  const pages = new Set(found.map((r) => r.page)).size;
  toast(
    `Marked ${found.length} match${found.length === 1 ? "" : "es"} on ${pages} page${pages === 1 ? "" : "s"}. Review them, then Save.`,
    7000,
  );
}


async function openRedactFind() {
  const query = el("input", "field");
  query.placeholder = "Text to find, for example a name";
  query.setAttribute("aria-label", "Text to find");
  const matchCase = checkControl("Match upper and lower case", false);
  let preset = null;
  const chips = el("div", "chips");
  const setPreset = (p) => {
    preset = p;
    query.disabled = !!p;
    if (p) query.value = "";
    chips
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("on", b.dataset.key === (p && p[0])));
  };
  for (const p of REDACT_PRESETS) {
    const b = btn(
      p[1],
      null,
      () => setPreset(preset && preset[0] === p[0] ? null : p),
      "small ghost",
    );
    b.dataset.key = p[0];
    chips.append(b);
  }
  const body = el("div", "dlg-body");
  body.append(
    optionRow("Find", query),
    el("p", "muted small", "Or find a kind of text:"),
    chips,
    matchCase,
    el(
      "p",
      "muted small",
      "Matches are only marked. You can review, resize or delete them before saving.",
    ),
  );
  const choice = await dialog("Find text to redact", body, [
    { label: "Cancel" },
    { label: "Mark matches", primary: true },
  ]);
  if (choice !== 1) return;
  const text = query.value.trim();
  if (!preset && !text) return;
  const re = preset
    ? new RegExp(preset[2], "gi")
    : new RegExp(
        escapeRegExp(text).replace(/\s+/g, "\\s+"),
        matchCase.input.checked ? "g" : "gi",
      );
  const found = await withBusy("Searching…", (b) =>
    findTextRects(re, (n) => b.set(n / V.doc.n, `Page ${n} of ${V.doc.n}`)),
  );
  if (!found) return;
  if (!found.length) return toast("Nothing found.");
  markFound(found);
}
