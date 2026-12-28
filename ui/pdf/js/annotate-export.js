/* Writes the editing layer into a copy of the PDF with pdf-lib. */
"use strict";

const { LineCapStyle } = PDFLib;
/* Standard PDF fonts per family: regular, bold, italic, bold italic. */
const EXPORT_FONTS = {
  sans: [
    "Helvetica",
    "HelveticaBold",
    "HelveticaOblique",
    "HelveticaBoldOblique",
  ],
  serif: [
    "TimesRoman",
    "TimesRomanBold",
    "TimesRomanItalic",
    "TimesRomanBoldItalic",
  ],
  mono: ["Courier", "CourierBold", "CourierOblique", "CourierBoldOblique"],
};

function hexColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/* Returns the edited file's bytes. Items are in displayed coordinates (top-left origin). */
async function exportAnnotated(bytes, name, password, redactOpts) {
  const { lib: opened } = await openLib(bytes, name, password);
  if (typeof applyForms === "function") applyForms(opened);
  // Marked areas are removed for real: see redact.js. The rest of the export draws on the result.
  Redact.last = null;
  const marks = Ann.items.filter((i) => i.type === "redact");
  const lib = marks.length
    ? await redactDocument(
        opened,
        marks,
        redactOpts || { dpi: 200, ocr: false, scrub: true },
      )
    : opened;
  const ctx = exportContext(lib);
  const pages = lib.getPages();
  for (const item of Ann.items) {
    const page = pages[item.page - 1];
    if (page) await drawExportItem(ctx, page, item);
  }
  if (ctx.lossy)
    toast(
      "Some characters can’t be written with the standard font and were replaced by “?”.",
      6000,
    );
  const saved = await saveLib(lib);
  if (Redact.last)
    Redact.last.check = await verifyRedaction(saved, Redact.last);
  return saved;
}

/* Per-export state: fonts embedded so far, pictures embedded so far, and whether a character was replaced. */
function exportContext(lib) {
  const fonts = new Map();
  const ctx = { lib, lossy: false, embedded: new Map() };
  ctx.fontFor = async (family = "sans", bold = false, italic = false) => {
    const key = family + bold + italic;
    if (!fonts.has(key)) {
      const names = EXPORT_FONTS[family][(bold ? 1 : 0) + (italic ? 2 : 0)];
      const font = await lib.embedFont(StandardFonts[names]);
      fonts.set(key, { font, encodable: new Set(font.getCharacterSet()) });
    }
    return fonts.get(key);
  };
  /* Characters the standard fonts lack become "?". */
  ctx.safe = (raw, enc) =>
    [...raw]
      .map((c) => {
        if (enc.has(c.codePointAt(0))) return c;
        ctx.lossy = true;
        return "?";
      })
      .join("");
  return ctx;
}

/* Writes one item onto `page` of the saved copy. `g` bundles what every item needs. */
async function drawExportItem(ctx, page, item) {
  const f = pageFrame(page);
  const g = {
    page,
    at: (x, y) => f.pt(x, f.H - y), // displayed top-left coords -> user space
    rotate: degrees(f.rot),
    color: hexColor(item.color || "#000000"),
  };
  switch (item.type) {
    case "replace":
      return drawReplaced(ctx, g, item);
    case "text":
      return drawTyped(ctx, g, item);
    case "cover":
      return fillBox(g, item, hexColor(item.bg));
    case "highlight":
      return fillBox(g, item, g.color, {
        opacity: 0.35,
        blendMode: BlendMode.Multiply,
      });
    case "rect":
      return strokeBox(g, item);
    case "ellipse":
      return drawEllipseItem(g, item);
    case "line":
    case "arrow":
    case "draw":
      return drawStroke(g, item);
    case "image":
      return drawPicture(ctx, g, item);
  }
}

function drawLabel(g, text, { x, y, size, font }) {
  g.page.drawText(text, { x, y, size, font, color: g.color, rotate: g.rotate });
}
/* A text run that replaces the original: its background first, then the new words. */
async function drawReplaced(ctx, g, item) {
  const [cx, cy] = g.at(item.x - 1, item.y + item.h);
  g.page.drawRectangle({
    x: cx,
    y: cy,
    width: item.w + 2,
    height: item.h,
    color: hexColor(item.bg),
    rotate: g.rotate,
  });
  const { font, encodable } = await ctx.fontFor(
    GENERIC[item.font] || "sans",
    item.bold,
    item.italic,
  );
  const text = ctx.safe(item.text, encodable);
  if (!text.trim()) return;
  const [x, y] = g.at(item.x, item.base);
  drawLabel(g, text, { x, y, size: item.size, font });
}
async function drawTyped(ctx, g, item) {
  const { font, encodable } = await ctx.fontFor(
    GENERIC[item.font] || "sans",
    item.bold,
    item.italic,
  );
  textLines(item).forEach((raw, i) => {
    const text = ctx.safe(raw, encodable);
    if (!text.trim()) return;
    const [x, y] = g.at(
      item.x,
      item.y + item.size * (TEXT_BASELINE + i * LINE_HEIGHT),
    );
    drawLabel(g, text, { x, y, size: item.size, font });
  });
}
function fillBox(g, item, color, extra = {}) {
  const [x, y] = g.at(item.x, item.y + item.h);
  g.page.drawRectangle({
    x,
    y,
    width: item.w,
    height: item.h,
    color,
    rotate: g.rotate,
    ...extra,
  });
}
function strokeBox(g, item) {
  const [x, y] = g.at(item.x, item.y + item.h);
  g.page.drawRectangle({
    x,
    y,
    width: item.w,
    height: item.h,
    borderColor: g.color,
    borderWidth: item.width,
    rotate: g.rotate,
  });
}
function drawEllipseItem(g, item) {
  const [x, y] = g.at(item.x + item.w / 2, item.y + item.h / 2);
  g.page.drawEllipse({
    x,
    y,
    xScale: item.w / 2,
    yScale: item.h / 2,
    borderColor: g.color,
    borderWidth: item.width,
    rotate: g.rotate,
  });
}
function drawSegment(g, a, b, thickness) {
  const [x1, y1] = g.at(a[0], a[1]);
  const [x2, y2] = g.at(b[0], b[1]);
  g.page.drawLine({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness,
    color: g.color,
    lineCap: LineCapStyle.Round,
  });
}
/* Lines, arrows and freehand drawings: every consecutive pair of points is one segment. */
function drawStroke(g, item) {
  if (item.type === "draw") {
    for (let i = 1; i < item.pts.length; i++)
      drawSegment(g, item.pts[i - 1], item.pts[i], item.width);
    return;
  }
  drawSegment(g, [item.x1, item.y1], [item.x2, item.y2], item.width);
  if (item.type === "arrow")
    for (const tip of arrowHead(item))
      drawSegment(g, [item.x2, item.y2], tip, item.width);
}
async function drawPicture(ctx, g, item) {
  if (!ctx.embedded.has(item.img)) {
    const data = await (await fetch(Ann.imgs.get(item.img))).arrayBuffer();
    ctx.embedded.set(item.img, await ctx.lib.embedPng(data));
  }
  const [x, y] = g.at(item.x, item.y + item.h);
  g.page.drawImage(ctx.embedded.get(item.img), {
    x,
    y,
    width: item.w,
    height: item.h,
    rotate: g.rotate,
  });
}

/* Toolbar “Save”: write the edits into the file, download it and keep working on the result. */
async function saveEdited() {
  if (!V.doc) return;
  if (!Ann.items.length && !Forms.dirty)
    return toast("Nothing to save yet. Add text, shapes or a signature first.");
  const doc = V.doc;
  const redacting = Ann.items.some((i) => i.type === "redact");
  let redactOpts;
  if (redacting) {
    redactOpts = await askRedactOptions();
    if (!redactOpts) return;
  }
  const out = await withBusy(redacting ? "Redacting…" : "Saving…", () =>
    exportAnnotated(doc.bytes, doc.name, doc.password, redactOpts),
  );
  if (!out) return;
  if (
    Redact.last &&
    !(await showRedactionReport(Redact.last, Redact.last.check))
  )
    return;
  const name =
    baseName(doc.name) + (redacting ? "-redacted.pdf" : "-edited.pdf");
  saveBytes(out, name);
  setAnnotating(false);
  await openDocument(out, name, doc.source);
  toast("Saved as " + name);
}
