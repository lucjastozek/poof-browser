/* Redaction that really removes things. Marked areas are not covered with a box on top of the
   text: when the file is saved, every page that has a marked area is drawn to a picture, the
   areas are painted black in that picture, and the page is replaced by the picture. The text and
   vector drawing underneath no longer exist in the saved file. The file is rebuilt from scratch
   (so nothing left over from the old pages travels along), the document info is cleared, and a
   check reads the result back to confirm that none of the covered text survives. */
"use strict";

const Redact = { last: null }; // the report of the latest save with redactions

/* ---------- finding text to mark ---------- */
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

/* Rectangles (page points) of every match of `re` in the document. */
async function findTextRects(re, onPage) {
  const out = [];
  const pdf = V.doc.pdf;
  for (let num = 1; num <= V.doc.n; num++) {
    onPage && onPage(num);
    const page = await pdf.getPage(num);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    let full = "";
    const spans = []; // [start, end, item] in `full`
    for (const it of content.items) {
      if (typeof it.str !== "string") continue;
      spans.push([full.length, full.length + it.str.length, it]);
      full += it.str + (it.hasEOL ? "\n" : "");
    }
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(full))) {
      if (!m[0].length) {
        re.lastIndex++;
        continue;
      }
      const end = m.index + m[0].length;
      const parts = [];
      for (const [s, e, it] of spans) {
        if (e <= m.index || s >= end || !it.str.trim()) continue;
        parts.push(
          itemPartBox(
            it,
            viewport,
            Math.max(0, m.index - s),
            Math.min(it.str.length, end - s),
          ),
        );
      }
      // Pieces on one line become one box.
      let cur = null;
      for (const p of parts) {
        if (
          cur &&
          Math.abs(p.y + p.h / 2 - (cur.y + cur.h / 2)) <
            Math.max(p.h, cur.h) * 0.6
        ) {
          const x = Math.min(cur.x, p.x),
            y = Math.min(cur.y, p.y);
          cur = {
            x,
            y,
            w: Math.max(cur.x + cur.w, p.x + p.w) - x,
            h: Math.max(cur.y + cur.h, p.y + p.h) - y,
          };
        } else {
          if (cur) out.push({ page: num, ...cur });
          cur = { ...p };
        }
      }
      if (cur) out.push({ page: num, ...cur });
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

/* ---------- before saving ---------- */
async function askRedactOptions() {
  const marks = Ann.items.filter((i) => i.type === "redact");
  const pages = new Set(marks.map((i) => i.page)).size;
  const body = el("div", "dlg-body");
  const ocr = checkControl(
    "Make the redacted pages searchable again (text recognition, slower)",
    false,
  );
  const info = checkControl(
    "Remove title, author and other document info",
    true,
  );
  const dpi = selectControl(
    [
      ["150", "150 dpi (smaller file)"],
      ["200", "200 dpi"],
      ["300", "300 dpi (sharper)"],
    ],
    "200",
  );
  body.append(
    el(
      "p",
      "",
      `${marks.length} area${marks.length === 1 ? "" : "s"} on ${pages} page${pages === 1 ? "" : "s"} will be removed for good. Those pages become pictures, so their text and drawings under the marks no longer exist in the saved file. Other pages stay as they are.`,
    ),
    el(
      "p",
      "muted small",
      "A redacted copy has no form fields or bookmarks, so nothing hidden in them can leak. Your original file is not changed.",
    ),
    optionRow("Picture quality", dpi),
    ocr,
    info,
  );
  const choice = await dialog("Apply redactions", body, [
    { label: "Cancel" },
    { label: "Redact and save", primary: true },
  ]);
  if (choice !== 1) return null;
  return { dpi: +dpi.value, ocr: ocr.input.checked, scrub: info.input.checked };
}

/* ---------- the redaction itself ---------- */
/* Strings of the text that lies under the marked areas (read before they are painted over). */
async function textUnder(page, rects) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const found = new Set();
  for (const it of content.items) {
    const str = (it.str || "").trim();
    if (str.length < 3) continue;
    const box = itemPartBox(it, viewport);
    const area = Math.max(box.w * box.h, 1);
    for (const r of rects) {
      const ix = Math.min(box.x + box.w, r.x + r.w) - Math.max(box.x, r.x);
      const iy = Math.min(box.y + box.h, r.y + r.h) - Math.max(box.y, r.y);
      if (ix > 0 && iy > 0 && (ix * iy) / area > 0.25) {
        found.add(str);
        break;
      }
    }
  }
  return [...found];
}

const canvasJpeg = (canvas, q) =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      async (b) =>
        b
          ? resolve(new Uint8Array(await b.arrayBuffer()))
          : reject(new Error("Could not draw a page")),
      "image/jpeg",
      q,
    ),
  );

/* Returns a new pdf-lib document: the other pages copied, the marked pages as pictures. */
async function redactDocument(lib, marks, opts) {
  const pdf = V.doc.pdf;
  const byPage = new Map();
  for (const m of marks) byPage.set(m.page, [...(byPage.get(m.page) || []), m]);
  const out = await PDFDocument.create();
  const count = lib.getPageCount();
  const keep = [];
  for (let i = 0; i < count; i++) if (!byPage.has(i + 1)) keep.push(i);
  const copies = keep.length ? await out.copyPages(lib, keep) : [];
  const report = {
    pages: [...byPage.keys()].sort((a, b) => a - b),
    forbidden: new Set(),
    opts,
    areas: marks.length,
  };
  const font = opts.ocr ? await out.embedFont(StandardFonts.Helvetica) : null;
  let ci = 0;
  for (let i = 0; i < count; i++) {
    if (!byPage.has(i + 1)) {
      out.addPage(copies[ci++]);
      continue;
    }
    const rects = byPage.get(i + 1);
    const {
      canvas,
      ctx,
      scale,
      page: jsPage,
      pts,
    } = await renderForOcr(pdf, i + 1, opts.dpi);
    for (const s of await textUnder(jsPage, rects)) report.forbidden.add(s);
    ctx.fillStyle = "#000";
    for (const r of rects)
      ctx.fillRect(
        Math.floor(r.x * scale) - 1,
        Math.floor(r.y * scale) - 1,
        Math.ceil(r.w * scale) + 2,
        Math.ceil(r.h * scale) + 2,
      );
    const image = await out.embedJpg(await canvasJpeg(canvas, 0.92));
    const page = out.addPage([pts.w, pts.h]);
    page.drawImage(image, { x: 0, y: 0, width: pts.w, height: pts.h });
    if (opts.ocr) {
      const { words } = await ocrCanvas(canvas);
      addOcrWords(page, words, scale, font);
    }
    canvas.width = canvas.height = 0;
  }
  if (opts.ocr) await ocrStop();
  out.setProducer("poof");
  out.setCreator("poof");
  if (!opts.scrub) {
    if (lib.getTitle()) out.setTitle(lib.getTitle());
    if (lib.getAuthor()) out.setAuthor(lib.getAuthor());
    if (lib.getSubject()) out.setSubject(lib.getSubject());
  }
  report.forbidden = [...report.forbidden];
  Redact.last = report;
  return out;
}

/* ---------- the check: read the saved file back ---------- */
async function verifyRedaction(bytes, report) {
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  const redacted = new Set(report.pages);
  const problems = [];
  const elsewhere = new Map(); // text -> pages outside the marked ones
  const words = [
    ...new Set(report.forbidden.map((s) => s.toLowerCase())),
  ].filter((s) => s.length >= 4);
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const text = (await page.getTextContent()).items
      .map((i) => i.str)
      .join(" ")
      .toLowerCase();
    if (redacted.has(n)) {
      if (!report.opts.ocr && text.trim())
        problems.push(`Page ${n} still has selectable text.`);
      for (const w of words)
        if (text.includes(w)) problems.push(`Page ${n} still contains “${w}”.`);
      if ((await page.getAnnotations()).length)
        problems.push(`Page ${n} still has annotations.`);
    } else {
      for (const w of words)
        if (text.includes(w))
          elsewhere.set(w, [...(elsewhere.get(w) || []), n]);
    }
  }
  const meta = await pdf
    .getMetadata()
    .catch(() => ({ info: {}, metadata: null }));
  if (report.opts.scrub) {
    for (const k of ["Title", "Author", "Subject", "Keywords"])
      if (meta.info && meta.info[k])
        problems.push(`The document ${k.toLowerCase()} is still set.`);
    if (meta.metadata) problems.push("The file still has XMP metadata.");
  }
  if (await pdf.getAttachments().catch(() => null))
    problems.push("The file still has attachments.");
  return {
    problems,
    elsewhere: [...elsewhere].map(([w, pages]) => ({ text: w, pages })),
    pages: pdf.numPages,
  };
}

/* Shows what the check found. Resolves true when the person wants the file saved. */
async function showRedactionReport(report, check) {
  const body = el("div", "dlg-body");
  const list = el("ul", "report");
  const line = (ok, text) => {
    const li = el("li", ok ? "ok" : "warn");
    li.append(el("span", "mark", ok ? "✓" : "!"), el("span", "", text));
    list.append(li);
  };
  const n = report.pages.length;
  line(
    true,
    `${report.areas} area${report.areas === 1 ? "" : "s"} on ${n} page${n === 1 ? "" : "s"} were painted over and the pages turned into pictures.`,
  );
  if (check.problems.length)
    for (const p of check.problems.slice(0, 8)) line(false, p);
  else {
    line(true, "Nothing from the covered text was found in the saved file.");
    if (report.opts.scrub)
      line(true, "Title, author and other document info were removed.");
  }
  for (const e of check.elsewhere.slice(0, 6)) {
    const pages =
      e.pages.slice(0, 6).join(", ") + (e.pages.length > 6 ? "…" : "");
    line(
      false,
      `“${e.text}” also appears on page${e.pages.length === 1 ? "" : "s"} ${pages}, outside your marked areas.`,
    );
  }
  body.append(list);
  if (check.elsewhere.length)
    body.append(
      el(
        "p",
        "muted small",
        "Go back to mark those too, or save if they are meant to stay.",
      ),
    );
  const choice = await dialog(
    check.problems.length
      ? "Redaction check: problems found"
      : "Redaction check",
    body,
    [
      {
        label:
          check.elsewhere.length || check.problems.length
            ? "Back to editing"
            : "Cancel",
      },
      {
        label: check.problems.length ? "Save anyway" : "Save redacted copy",
        primary: true,
      },
    ],
  );
  return choice === 1;
}
