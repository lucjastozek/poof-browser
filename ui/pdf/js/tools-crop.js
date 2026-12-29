/* Crop tool: trims the margins of every page. */
"use strict";

defineTool({
  id: "crop",
  name: "Crop PDF",
  desc: "Trim the margins of every page.",
  icon: "artboard",
  group: "Edit",
  accept: "pdf",
  action: "Crop PDF",
  working: "Cropping…",
  main(wb, main) {
    const o = wb.opt;
    o.page = { w: A4_PT[0], h: A4_PT[1] };
    const stage = el("div", "crop-stage");
    const holder = el("div", "crop-page");
    const mask = el("div", "crop-keep");
    holder.append(mask);
    stage.append(holder);
    main.append(stage);
    o.mask = mask;
    renderThumb(wb.files[0], 0, 0, 420)
      .then(({ canvas, ratio }) => {
        holder.style.aspectRatio = String(ratio);
        holder.prepend(canvas);
        pdfjsFor(wb.files[0])
          .then((pdf) => pdf.getPage(1))
          .then((p) => {
            const v = p.getViewport({ scale: 1 });
            o.page = { w: v.width, h: v.height };
            updateCropPreview(wb);
          });
      })
      .catch(() => {});
  },
  options(wb, side) {
    const o = wb.opt;
    for (const k of ["top", "right", "bottom", "left"]) {
      o[k] = numberControl(0, 0, 500, 1);
      o[k].oninput = () => updateCropPreview(wb);
    }
    o.range = Object.assign(el("input", "field"), {
      placeholder: `All ${wb.files[0].pages} pages`,
    });
    side.append(
      el(
        "p",
        "muted",
        "Margins to cut off, in millimetres. The preview shows the first page.",
      ),
      optionRow("Top", o.top),
      optionRow("Right", o.right),
      optionRow("Bottom", o.bottom),
      optionRow("Left", o.left),
      optionRow("Pages", o.range),
    );
    updateCropPreview(wb);
  },
  async run(wb) {
    const [f] = wb.files;
    const o = wb.opt;
    const m = Object.fromEntries(
      ["top", "right", "bottom", "left"].map((k) => [
        k,
        Math.max(0, +o[k].value || 0) * MM_TO_PT,
      ]),
    );
    if (!Object.values(m).some((v) => v > 0))
      throw new UserError("Enter a margin to crop first.");
    const { lib } = await openLib(f.bytes, f.name, f.password);
    const pages = lib.getPages();
    for (const pi of rangeIndices(parseRanges(o.range.value, f.pages))) {
      const page = pages[pi];
      const fr = pageFrame(page);
      if (m.left + m.right >= fr.W - 10 || m.top + m.bottom >= fr.H - 10)
        throw new UserError(`The margins leave nothing of page ${pi + 1}.`);
      const a = fr.pt(m.left, m.bottom);
      const b = fr.pt(fr.W - m.right, fr.H - m.top);
      const [x, y] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
      const [w, h] = [Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
      page.setCropBox(x, y, w, h);
      page.setMediaBox(x, y, w, h);
    }
    return [await pdfResult(lib, `${baseName(f.name)}-cropped.pdf`)];
  },
});

function updateCropPreview(wb) {
  const o = wb.opt;
  if (!o.mask || !o.top) return;
  const pct = (k, total) =>
    clamp(((+o[k].value || 0) * MM_TO_PT * 100) / total, 0, 95);
  o.mask.style.cssText = `top:${pct("top", o.page.h)}%;bottom:${pct("bottom", o.page.h)}%;left:${pct("left", o.page.w)}%;right:${pct("right", o.page.w)}%`;
}
