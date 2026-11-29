/* Text recognition (OCR), entirely on this computer. The engine is Tesseract (WebAssembly) with
   the English model; it is loaded the first time it is needed and stopped when a job ends.
   Used by the "Make searchable" tool and, optionally, to keep redacted pages searchable. */
"use strict";

const OCR = { worker: null, starting: null, onProgress: null };
const OCR_BASE = location.origin + "/vendor/ocr";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.dataset.src = src;
    s.onload = () => resolve();
    s.onerror = () =>
      reject(new UserError("The text recognition engine could not be loaded."));
    document.head.append(s);
  });
}

async function ocrWorker() {
  if (OCR.worker) return OCR.worker;
  if (!OCR.starting)
    OCR.starting = (async () => {
      await loadScript(OCR_BASE + "/tesseract.min.js");
      const worker = await Tesseract.createWorker("eng", 1, {
        workerPath: OCR_BASE + "/worker.min.js",
        corePath: OCR_BASE + "/tesseract-core-simd-lstm.wasm.js",
        langPath: OCR_BASE,
        gzip: true,
        cacheMethod: "none",
        workerBlobURL: false,
        logger: (m) => OCR.onProgress && OCR.onProgress(m),
      });
      OCR.worker = worker;
      return worker;
    })().catch((e) => {
      OCR.starting = null;
      throw e;
    });
  return OCR.starting;
}

/* Words found in a canvas, with their boxes in canvas pixels. */
async function ocrCanvas(canvas) {
  const worker = await ocrWorker();
  const { data } = await worker.recognize(
    canvas,
    {},
    { blocks: true, text: true },
  );
  const raw =
    data.words ||
    (data.blocks || []).flatMap((b) =>
      (b.paragraphs || []).flatMap((p) =>
        (p.lines || []).flatMap((l) => l.words || []),
      ),
    );
  const words = raw
    .filter(
      (w) => w.text && w.text.trim() && (w.confidence ?? 100) > 35 && w.bbox,
    )
    .map((w) => ({
      text: w.text.trim(),
      x0: w.bbox.x0,
      y0: w.bbox.y0,
      x1: w.bbox.x1,
      y1: w.bbox.y1,
    }));
  return { words, text: data.text || "" };
}

async function ocrStop() {
  const worker = OCR.worker;
  OCR.worker = null;
  OCR.starting = null;
  OCR.onProgress = null;
  if (worker) await worker.terminate().catch(() => {});
}

/* A page drawn to a canvas for recognition or flattening. */
async function renderForOcr(pdf, num, dpi) {
  const page = await pdf.getPage(num);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(dpi / 72, 6000 / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, ctx, scale, page, pts: { w: base.width, h: base.height } };
}

/* Puts the recognized words into the page as invisible text, so search, selection and copy work
   while the page looks the same. Only characters of the standard font are kept. */
function addOcrWords(page, words, scale, font) {
  const f = pageFrame(page);
  const rotate = degrees(f.rot);
  const known = new Set(font.getCharacterSet());
  for (const w of words) {
    const text = [...w.text]
      .map((c) => (known.has(c.codePointAt(0)) ? c : "?"))
      .join("");
    if (!text.replace(/\?/g, "").trim()) continue;
    const x = w.x0 / scale,
      width = (w.x1 - w.x0) / scale,
      bottom = w.y1 / scale,
      height = (w.y1 - w.y0) / scale;
    let size = Math.max(2, height * 0.8);
    const natural = font.widthOfTextAtSize(text, size);
    if (natural > width * 1.02) size = Math.max(1, (size * width) / natural);
    const [ux, uy] = f.pt(x, f.H - (bottom - height * 0.18));
    page.drawText(text, { x: ux, y: uy, size, font, opacity: 0, rotate });
  }
}

defineTool({
  id: "ocr",
  name: "Make searchable (OCR)",
  desc: "Recognize the text in scanned pages so it can be searched, selected and copied.",
  icon: "search",
  group: "Convert from PDF",
  accept: "pdf",
  action: "Recognize text",
  working: "Starting text recognition…",
  options(wb, side) {
    const o = wb.opt;
    o.skip = checkControl("Skip pages that already have text", true);
    o.dpi = segControl(
      [
        ["150", "Fast"],
        ["200", "Balanced"],
        ["300", "Accurate"],
      ],
      o.dpi?.value || "200",
    );
    side.append(
      o.skip,
      optionRow("Quality", o.dpi),
      el(
        "p",
        "muted",
        "English text. Everything runs on this computer; nothing is uploaded. Pages look the same afterwards: the recognized text is added invisibly behind them.",
      ),
    );
  },
  async run(wb, progress) {
    const [f] = wb.files;
    const o = wb.opt;
    const { lib } = await openLib(f.bytes, f.name, f.password);
    const pdf = await pdfjsFor(f);
    const pages = lib.getPages();
    const font = await lib.embedFont(StandardFonts.Helvetica);
    let done = 0,
      skipped = 0,
      found = 0,
      index = 0;
    OCR.onProgress = (m) => {
      if (m.status === "recognizing text")
        progress.set(
          (index + m.progress) / pages.length,
          `Recognizing page ${index + 1} of ${pages.length}`,
        );
    };
    try {
      for (index = 0; index < pages.length; index++) {
        progress.set(
          index / pages.length,
          `Page ${index + 1} of ${pages.length}`,
        );
        if (o.skip.input.checked) {
          const tc = await (await pdf.getPage(index + 1)).getTextContent();
          if (tc.items.some((it) => it.str.trim())) {
            skipped++;
            continue;
          }
        }
        const { canvas, scale } = await renderForOcr(
          pdf,
          index + 1,
          +o.dpi.value,
        );
        const { words } = await ocrCanvas(canvas);
        addOcrWords(pages[index], words, scale, font);
        found += words.length;
        done++;
        canvas.width = canvas.height = 0; // release the bitmap
      }
    } finally {
      await ocrStop();
    }
    progress.set(1, "Saving…");
    wb.summary =
      done === 0
        ? "Every page already has text, so nothing was changed."
        : `Recognized ${found} words on ${done} page${done === 1 ? "" : "s"}` +
          (skipped
            ? `; ${skipped} page${skipped === 1 ? " already had" : "s already had"} text.`
            : ".");
    return [await pdfResult(lib, baseName(f.name) + "-searchable.pdf")];
  },
});

/* A scanned file (no text on its first pages) gets an offer to make it searchable. */
V.on("doc", async (doc) => {
  try {
    const n = Math.min(doc.n, 3);
    for (let i = 1; i <= n; i++) {
      const tc = await (await doc.pdf.getPage(i)).getTextContent();
      if (tc.items.some((it) => it.str.trim())) return;
    }
    if (V.doc !== doc || !doc.n) return;
    toast(
      "This looks like a scan: its text can’t be searched or selected.",
      14000,
      {
        label: "Make searchable",
        run: () =>
          startTool(
            PDF_TOOLS.find((t) => t.id === "ocr"),
            [new File([doc.bytes], doc.name, { type: "application/pdf" })],
          ),
      },
    );
  } catch (_) {}
});
