/* Document properties dialog and printing of the open PDF. */
"use strict";

async function showProperties() {
  if (!V.doc) return;
  const { info } = await V.doc.pdf.getMetadata().catch(() => ({ info: {} }));
  const page = await V.doc.pdf.getPage(1);
  const v = page.getViewport({ scale: 1 });
  const mm = (pt) => Math.round((pt / 72) * 25.4);
  const rows = [
    ["File", V.doc.name],
    ["Size", fmtBytes(V.doc.bytes.length)],
    ["Pages", V.doc.n],
    ["Page size", `${mm(v.width)} × ${mm(v.height)} mm`],
    ["Title", info.Title],
    ["Author", info.Author],
    ["Subject", info.Subject],
    ["Created with", info.Creator],
    ["PDF producer", info.Producer],
    ["PDF version", info.PDFFormatVersion],
  ].filter((r) => r[1]);
  const dl = el("dl", "props");
  rows.forEach(([k, val]) =>
    dl.append(el("dt", "", k), el("dd", "", String(val))),
  );
  dialog("Document properties", dl);
}

async function printDocument() {
  if (!V.doc) return;
  const area = $("printArea");
  const urls = [];
  const doc = V.doc;
  await withBusy("Preparing to print…", async (b) => {
    area.replaceChildren();
    for (let i = 1; i <= doc.n; i++) {
      b.set((i - 1) / doc.n, `Preparing page ${i} of ${doc.n}`);
      const page = await doc.pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({
        canvasContext: canvas.getContext("2d", { alpha: false }),
        viewport,
      }).promise;
      const url = URL.createObjectURL(
        await canvasBlob(canvas, "image/jpeg", 0.92),
      );
      urls.push(url);
      const img = new Image();
      img.src = url;
      area.append(img);
      canvas.width = canvas.height = 0;
    }
  });
  if (!area.children.length) return;
  await Promise.all([...area.children].map((i) => i.decode().catch(() => {})));
  const cleanup = () => {
    area.replaceChildren();
    urls.forEach(URL.revokeObjectURL);
  };
  window.addEventListener("afterprint", cleanup, { once: true });
  window.print();
}
