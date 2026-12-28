/* Watermark tool: stamps text or an image across pages, optionally tiled. */
"use strict";

const WATERMARK_ANGLES = [
  ["45", "Diagonal (45°)"],
  ["0", "Horizontal"],
  ["-45", "Diagonal (−45°)"],
  ["90", "Vertical"],
];

/* Bottom-left corner of an unrotated w x h box whose centre (cx, cy) is turned by `deg`. */
function anchorForCentre(cx, cy, w, h, deg) {
  const t = (deg * Math.PI) / 180;
  return [
    cx - (w / 2) * Math.cos(t) + (h / 2) * Math.sin(t),
    cy - (w / 2) * Math.sin(t) - (h / 2) * Math.cos(t),
  ];
}

defineTool({
  id: "watermark",
  name: "Add watermark",
  desc: "Stamp text or an image across the pages.",
  icon: "drop",
  group: "Edit",
  accept: "pdf",
  action: "Add watermark",
  working: "Adding watermark…",
  options(wb, side) {
    const o = wb.opt;
    o.kind = segControl(
      [
        ["text", "Text"],
        ["image", "Image"],
      ],
      o.kind?.value || "text",
      () => show(),
    );
    o.text = Object.assign(el("input", "field"), {
      value: o.text?.value || "CONFIDENTIAL",
    });
    o.size = numberControl(o.size?.value || 64, 8, 400);
    o.color = Object.assign(el("input", "color"), {
      type: "color",
      value: o.color?.value || "#d6342a",
    });
    o.image = null;
    o.imageBtn = btn(
      "Choose image…",
      "pic",
      async () => {
        const [file] = await pickFiles("image/png,image/jpeg", false);
        if (!file) return;
        o.image = file;
        o.imageBtn.lastChild.textContent = file.name;
      },
      "small",
    );
    o.scale = numberControl(50, 5, 100);
    o.opacity = Object.assign(el("input", "range"), {
      type: "range",
      min: 5,
      max: 100,
      value: 30,
    });
    o.angle = selectControl(WATERMARK_ANGLES, o.angle?.value || "45");
    o.tile = checkControl("Repeat across the page", false);
    o.range = Object.assign(el("input", "field"), {
      placeholder: `All ${wb.files[0].pages} pages`,
    });
    const textBox = el("div", "stack");
    textBox.append(
      optionRow("Text", o.text),
      optionRow("Font size", o.size),
      optionRow("Color", o.color),
    );
    const imageBox = el("div", "stack");
    imageBox.append(o.imageBtn, optionRow("Width (% of page)", o.scale));
    const show = () => {
      textBox.hidden = o.kind.value !== "text";
      imageBox.hidden = o.kind.value !== "image";
    };
    side.append(
      o.kind,
      textBox,
      imageBox,
      optionRow("Opacity", o.opacity),
      optionRow("Rotation", o.angle),
      o.tile,
      optionRow("Pages", o.range),
    );
    show();
  },
  async run(wb) {
    const [f] = wb.files;
    const o = wb.opt;
    const asImage = o.kind.value === "image";
    if (asImage && !o.image) throw new UserError("Choose an image first.");
    if (!asImage && !o.text.value.trim())
      throw new UserError("Type the watermark text first.");
    const { lib } = await openLib(f.bytes, f.name, f.password);
    const font = await lib.embedFont(StandardFonts.HelveticaBold);
    const pic = asImage ? await embedUpload(lib, o.image) : null;
    const opacity = clamp(+o.opacity.value / 100, 0.05, 1);
    const deg = +o.angle.value;
    const color = hexColor(o.color.value);
    const text = o.text.value.trim().replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
    const size = +o.size.value || 64;
    const pages = lib.getPages();
    for (const pi of rangeIndices(parseRanges(o.range.value, f.pages))) {
      const page = pages[pi];
      const fr = pageFrame(page);
      const w = asImage
        ? (fr.W * clamp(+o.scale.value, 5, 100)) / 100
        : font.widthOfTextAtSize(text, size);
      const h = asImage ? (w * pic.height) / pic.width : size * 0.72;
      const centres = [];
      if (o.tile.input.checked) {
        const stepX = Math.max(w, 1) * 1.5;
        const stepY = Math.max(h, 1) * 3;
        for (
          let y = stepY / 2, r = 0;
          y < fr.H + stepY && r < 40;
          y += stepY, r++
        ) {
          for (
            let x = (r % 2 ? stepX / 2 : 0) + stepX / 4;
            x < fr.W + stepX && centres.length < 400;
            x += stepX
          )
            centres.push([x, y]);
        }
      } else centres.push([fr.W / 2, fr.H / 2]);
      for (const [cx, cy] of centres) {
        const [ax, ay] = anchorForCentre(cx, cy, w, h, deg);
        const [ux, uy] = fr.pt(ax, ay);
        const rotate = degrees(deg + fr.rot);
        if (asImage)
          page.drawImage(pic, {
            x: ux,
            y: uy,
            width: w,
            height: h,
            rotate,
            opacity,
          });
        else
          page.drawText(text, {
            x: ux,
            y: uy,
            size,
            font,
            color,
            rotate,
            opacity,
          });
      }
    }
    return [await pdfResult(lib, `${baseName(f.name)}-watermarked.pdf`)];
  },
});

async function embedUpload(lib, file) {
  const bytes = await readBytes(file);
  return /png$/i.test(file.type) ? lib.embedPng(bytes) : lib.embedJpg(bytes);
}
