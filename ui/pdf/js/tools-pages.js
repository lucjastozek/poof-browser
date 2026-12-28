/* Page tools: merge, split, remove, extract, organize and rotate. */
"use strict";

/* A new document holding `indices` (0-based, repeats allowed) of `lib`, in that order. */
async function subsetDocument(lib, indices) {
  const out = await PDFDocument.create();
  const pages = await out.copyPages(lib, indices);
  pages.forEach((p) => out.addPage(p));
  return out;
}
const pdfResult = async (doc, name) => ({
  name,
  bytes: await saveLib(doc),
  type: "application/pdf",
});

defineTool({
  id: "merge",
  name: "Merge PDF",
  desc: "Combine several PDFs into one, in the order you choose.",
  icon: "merge",
  group: "Organize",
  accept: "pdf",
  multi: true,
  action: "Merge PDF",
  working: "Merging…",
  ready: (wb) => wb.files.length >= 2,
  options(wb, side) {
    const pages = wb.files.reduce((n, f) => n + f.pages, 0);
    side.append(
      el(
        "p",
        "muted",
        wb.files.length < 2
          ? "Add at least two files."
          : `${wb.files.length} files · ${pages} pages in total. Use the arrows to change the order.`,
      ),
    );
  },
  async run(wb, progress) {
    const out = await PDFDocument.create();
    for (const [i, f] of wb.files.entries()) {
      progress.set(i / wb.files.length, `Adding ${f.name}`);
      const { lib } = await openLib(f.bytes, f.name, f.password);
      (await out.copyPages(lib, lib.getPageIndices())).forEach((p) =>
        out.addPage(p),
      );
      await frame();
    }
    return [await pdfResult(out, "merged.pdf")];
  },
});

defineTool({
  id: "split",
  name: "Split PDF",
  desc: "Cut a PDF into several files by page ranges, size or page.",
  icon: "scissors",
  group: "Organize",
  accept: "pdf",
  action: "Split PDF",
  working: "Splitting…",
  options(wb, side) {
    const o = wb.opt;
    o.mode = segControl(
      [
        ["ranges", "Ranges"],
        ["every", "Every N"],
        ["single", "Each page"],
      ],
      o.mode?.value || "ranges",
      () => show(),
    );
    o.ranges = el("input", "field");
    o.ranges.placeholder = "e.g. 1-3, 5, 8-";
    o.ranges.value = o.ranges.value || "";
    o.merge = checkControl("Merge all ranges into one PDF", false);
    o.every = numberControl(1, 1, wb.files[0].pages);
    const rangeBox = el("div", "stack");
    rangeBox.append(
      optionRow(
        "Page ranges",
        o.ranges,
        `The file has ${wb.files[0].pages} pages. Each range becomes its own file.`,
      ),
      o.merge,
    );
    const everyBox = el("div", "stack");
    everyBox.append(optionRow("Pages per file", o.every));
    const show = () => {
      rangeBox.hidden = o.mode.value !== "ranges";
      everyBox.hidden = o.mode.value !== "every";
    };
    side.append(o.mode, rangeBox, everyBox);
    show();
  },
  async run(wb) {
    const [f] = wb.files;
    const o = wb.opt;
    const { lib } = await openLib(f.bytes, f.name, f.password);
    const base = baseName(f.name);
    const total = f.pages;
    let groups; // [{label, indices}]
    if (o.mode.value === "single")
      groups = Array.from({ length: total }, (_, i) => ({
        label: "page-" + (i + 1),
        indices: [i],
      }));
    else if (o.mode.value === "every") {
      const n = Math.max(1, Math.floor(+o.every.value || 1));
      groups = [];
      for (let s = 0; s < total; s += n)
        groups.push({
          label: `${s + 1}-${Math.min(total, s + n)}`,
          indices: rangeIndices([[s + 1, Math.min(total, s + n)]]),
        });
    } else {
      const ranges = parseRanges(o.ranges.value, total);
      groups = o.merge.input.checked
        ? [
            {
              label: "split",
              indices: ranges.flatMap(([a, b]) => rangeIndices([[a, b]])),
            },
          ]
        : ranges.map(([a, b]) => ({
            label: a === b ? "page-" + a : `${a}-${b}`,
            indices: rangeIndices([[a, b]]),
          }));
    }
    if (groups.length === 1 && o.mode.value !== "ranges")
      throw new UserError(
        "That would produce a single file identical to the original.",
      );
    const results = [];
    for (const g of groups)
      results.push(
        await pdfResult(
          await subsetDocument(lib, g.indices),
          `${base}-${g.label}.pdf`,
        ),
      );
    wb.summary = `${f.name} was split into ${results.length} file${results.length === 1 ? "" : "s"}.`;
    return results;
  },
});

