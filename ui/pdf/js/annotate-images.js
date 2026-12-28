/* Editing layer: images already in the page, placed images and signatures (part of annotate.js). */
"use strict";

/* Product of two PDF-style affine matrices [a b c d e f]. */
const mulM = (m, n) => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];
/* Images smaller than this (page units) are ignored: they are almost always decoration. */
const MIN_IMAGE_BOX = 6;
const PLACED_IMAGE_FRACTION = 0.35;
const MAX_EMBED_SIDE = 1600;

/* Page-unit bounding box of the unit square drawn through matrix `ctm`. */
function unitSquareBox(ctm, vp) {
  const pts = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([x, y]) =>
    vp.convertToViewportPoint(
      ctm[0] * x + ctm[2] * y + ctm[4],
      ctm[1] * x + ctm[3] * y + ctm[5],
    ),
  );
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

/* Boxes (page units) of the images a page paints, found by following the content stream's transforms. */
async function ensureImages(p) {
  if (p.imgBoxes || p.imgBusy || !V.doc) return;
  p.imgBusy = true;
  const doc = V.doc;
  try {
    const page = await doc.pdf.getPage(p.num);
    const vp = page.getViewport({ scale: 1, rotation: page.rotate });
    const { fnArray, argsArray } = await page.getOperatorList();
    const O = pdfjsLib.OPS;
    const painters = new Set(
      [
        O.paintImageXObject,
        O.paintInlineImageXObject,
        O.paintImageMaskXObject,
        O.paintJpegXObject,
      ].filter((v) => v != null),
    );
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    const boxes = [];
    fnArray.forEach((fn, i) => {
      if (fn === O.save) stack.push(ctm);
      else if (fn === O.restore) ctm = stack.pop() || ctm;
      else if (fn === O.transform) ctm = mulM(argsArray[i], ctm);
      else if (fn === O.paintFormXObjectBegin)
        (stack.push(ctm),
          argsArray[i][0] && (ctm = mulM(argsArray[i][0], ctm)));
      else if (fn === O.paintFormXObjectEnd) ctm = stack.pop() || ctm;
      else if (painters.has(fn)) {
        const box = unitSquareBox(ctm, vp);
        if (box.w >= MIN_IMAGE_BOX && box.h >= MIN_IMAGE_BOX) boxes.push(box);
      }
    });
    p.imgBoxes = boxes;
  } catch (e) {
    console.warn("image boxes failed", e);
    p.imgBoxes = [];
  }
  p.imgBusy = false;
  if (V.doc !== doc) p.imgBoxes = null;
}
/* The smallest page image under a point. */
function imageAt(page, pt) {
  const hits = (V.pages[page - 1].imgBoxes || []).filter((b) => inBox(b, pt));
  return hits.sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
}
function hoverImage(e) {
  const svg = e.currentTarget;
  const page = +svg.dataset.page;
  ensureImages(V.pages[page - 1]);
  const box = imageAt(page, pagePoint(e, svg));
  if (box === Ann.hover?.box) return;
  const old = Ann.hover;
  Ann.hover = box ? { page, box } : null;
  if (old) draw(old.page);
  draw(page);
}
function pickImage(page, pt) {
  const box = imageAt(page, pt);
  if (!box)
    return toast(
      V.pages[page - 1].imgBoxes
        ? "There’s no image here."
        : "Reading the page… try again in a moment.",
    );
  const old = Ann.pickImg;
  Ann.pickImg = { page, box };
  if (old && old.page !== page) draw(old.page);
  draw(page);
  refreshBar();
}
/* Paints over the picked image with the page color around it. */
function coverItem(t) {
  const p = V.pages[t.page - 1];
  const around = {
    x: t.box.x - 3,
    y: t.box.y - 3,
    w: t.box.w + 6,
    h: t.box.h + 6,
  };
  const bg = sampleColors(p, null, around).bg;
  return {
    id: Ann.nextId++,
    type: "cover",
    page: t.page,
    x: t.box.x - 0.5,
    y: t.box.y - 0.5,
    w: t.box.w + 1,
    h: t.box.h + 1,
    bg,
  };
}
function removePicked() {
  const t = Ann.pickImg;
  if (!t) return toast("Click an image in the page first.");
  snapshot();
  Ann.items.push(coverItem(t));
  Ann.pickImg = null;
  draw(t.page);
  refreshBar();
}
async function replacePicked() {
  const t = Ann.pickImg;
  if (!t) return toast("Click an image in the page first.");
  const [file] = await pickFiles("image/*", false);
  if (!file) return;
  const dataUrl = await fileToDataUrl(file);
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const ratio = img.naturalHeight / img.naturalWidth;
  const w = Math.min(t.box.w, t.box.h / ratio);
  const key = "img" + Ann.nextId;
  Ann.imgs.set(key, dataUrl);
  snapshot();
  Ann.items.push(coverItem(t));
  const item = {
    id: Ann.nextId++,
    type: "image",
    page: t.page,
    img: key,
    ratio,
    w,
    h: w * ratio,
    x: t.box.x + (t.box.w - w) / 2,
    y: t.box.y + (t.box.h - w * ratio) / 2,
  };
  Ann.items.push(item);
  Ann.pickImg = null;
  Ann.sel = item.id;
  setTool("select");
}

async function placeImage(dataUrl) {
  if (!V.doc) return;
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const num = V.current;
  const p = V.pages[num - 1];
  const w = Math.min(p.w * PLACED_IMAGE_FRACTION, img.naturalWidth);
  const key = "img" + Ann.nextId;
  Ann.imgs.set(key, dataUrl);
  const ratio = img.naturalHeight / img.naturalWidth;
  const box = scrollBox();
  // Centre it in the visible part of the page.
  const visibleMid =
    (box.scrollTop + box.clientHeight / 2 - V.tops[num - 1]) / V.scale;
  const item = addItem({
    type: "image",
    page: num,
    img: key,
    ratio,
    w,
    h: w * ratio,
    x: (p.w - w) / 2,
    y: clamp(visibleMid - (w * ratio) / 2, 0, p.h - w * ratio),
  });
  Ann.sel = item.id;
  if (!Ann.active) setAnnotating(true);
  setTool("select");
  draw(num);
  refreshBar();
}
async function fileToDataUrl(file) {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, MAX_EMBED_SIDE / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * k);
  c.height = Math.round(bitmap.height * k);
  c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}
async function addImageFromFile() {
  const [file] = await pickFiles("image/*", false);
  if (file) placeImage(await fileToDataUrl(file));
}
