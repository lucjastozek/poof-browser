/* Redaction that really removes things. Marked areas are not covered with a box on top of the
   text: when the file is saved, every page that has a marked area is drawn to a picture, the
   areas are painted in their chosen color, and the page is replaced by the picture. The text and
   vector drawing underneath no longer exist in the saved file. The file is rebuilt from scratch
   (so nothing left over from the old pages travels along), the document info is cleared, and a
   check reads the result back to confirm that none of the covered text survives. */
"use strict";

const Redact = { last: null }; // the report of the latest save with redactions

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
    for (const r of rects) {
      ctx.fillStyle = r.color || "#000000";
      ctx.fillRect(
        Math.floor(r.x * scale) - 1,
        Math.floor(r.y * scale) - 1,
        Math.ceil(r.w * scale) + 2,
        Math.ceil(r.h * scale) + 2,
      );
    }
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
