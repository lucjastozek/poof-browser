/* Edit tools: edit and sign, page numbers. */
"use strict";

const MM_TO_PT = 72 / 25.4;

defineTool({
  id: "edit",
  name: "Edit & sign",
  desc: "Add text, highlights, shapes, drawings, images and your signature.",
  icon: "edit-2",
  group: "Edit",
  async custom(files) {
    if (files.length)
      return openInViewer(files[0].bytes, files[0].name, { edit: true });
    const [f] = await pickFiles("application/pdf,.pdf", false);
    if (f) openFile(f, { edit: true });
  },
});

const NUMBER_POSITIONS = [
  ["bc", "Bottom center"],
  ["br", "Bottom right"],
  ["bl", "Bottom left"],
  ["tc", "Top center"],
  ["tr", "Top right"],
  ["tl", "Top left"],
];
const NUMBER_FORMATS = [
  ["n", "1, 2, 3"],
  ["page", "Page 1"],
  ["of", "Page 1 of 10"],
  ["slash", "1 / 10"],
];

function numberLabel(format, n, last) {
  return {
    n: `${n}`,
    page: `Page ${n}`,
    of: `Page ${n} of ${last}`,
    slash: `${n} / ${last}`,
  }[format];
}

defineTool({
  id: "numbers",
  name: "Add page numbers",
  desc: "Number the pages and choose where and how.",
  icon: "hashtag",
  group: "Edit",
  accept: "pdf",
  action: "Add page numbers",
  working: "Adding page numbers…",
  options(wb, side) {
    const o = wb.opt;
    o.pos = selectControl(NUMBER_POSITIONS, o.pos?.value || "bc");
    o.format = selectControl(NUMBER_FORMATS, o.format?.value || "n");
    o.first = numberControl(1, -999, 99999);
    o.size = numberControl(11, 6, 48);
    o.margin = numberControl(28, 0, 150);
    o.range = el("input", "field");
    o.range.placeholder = `All ${wb.files[0].pages} pages`;
    o.color = Object.assign(el("input", "color"), {
      type: "color",
      value: "#333333",
    });
    side.append(
      optionRow("Position", o.pos),
      optionRow("Format", o.format),
      optionRow("First number", o.first),
      optionRow("Font size", o.size),
      optionRow("Margin (pt)", o.margin),
      optionRow("Color", o.color),
      optionRow(
        "Pages",
        o.range,
        "Optional, e.g. 2-10. Numbering starts at the first of them.",
      ),
    );
  },
  async run(wb) {
    const [f] = wb.files;
    const o = wb.opt;
    const { lib } = await openLib(f.bytes, f.name, f.password);
    const font = await lib.embedFont(StandardFonts.Helvetica);
    const indices = rangeIndices(parseRanges(o.range.value, f.pages));
    const size = clamp(+o.size.value || 11, 6, 48);
    const margin = Math.max(0, +o.margin.value || 0);
    const first = Math.round(+o.first.value || 1);
    const last = first + indices.length - 1;
    const pages = lib.getPages();
    indices.forEach((pi, k) => {
      const page = pages[pi];
      const frame = pageFrame(page);
      const text = numberLabel(o.format.value, first + k, last);
      const w = font.widthOfTextAtSize(text, size);
      const [v, h] = o.pos.value;
      const x =
        h === "l"
          ? margin
          : h === "r"
            ? frame.W - margin - w
            : (frame.W - w) / 2;
      const y = v === "b" ? margin : frame.H - margin - size * 0.72;
      const [ux, uy] = frame.pt(x, y);
      page.drawText(text, {
        x: ux,
        y: uy,
        size,
        font,
        color: hexColor(o.color.value),
        rotate: degrees(frame.rot),
      });
    });
    return [await pdfResult(lib, `${baseName(f.name)}-numbered.pdf`)];
  },
});

