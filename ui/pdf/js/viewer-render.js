/* Viewer: page rendering, links and destinations (part of the viewer, see viewer.js). */
"use strict";

const LAYER_SELECTOR = "canvas,.textLayer,.links,.forms";

function enqueue(p) {
  if (p.busy || (p.rendered && !p.stale) || V.queue.includes(p)) return;
  V.queue.push(p);
  pump();
}
function pump() {
  while (V.active < RENDER_CONCURRENCY && V.queue.length) {
    // The page nearest the viewport goes first.
    const mid = scrollBox().scrollTop + scrollBox().clientHeight / 2;
    V.queue.sort(
      (a, b) =>
        Math.abs(V.tops[a.num - 1] - mid) - Math.abs(V.tops[b.num - 1] - mid),
    );
    const p = V.queue.shift();
    if (!p.want) continue;
    V.active++;
    renderPage(p)
      .catch((e) => console.warn("render failed", e))
      .finally(() => {
        V.active--;
        pump();
      });
  }
}

/* Draws the page at device resolution (capped by CANVAS_MAX_PIXELS) and puts the canvas in place. */
async function paintCanvas(p, page, viewport, rotation) {
  let q = Math.min(window.devicePixelRatio || 1, 3);
  if (viewport.width * viewport.height * q * q > CANVAS_MAX_PIXELS) {
    q = Math.sqrt(CANVAS_MAX_PIXELS / (viewport.width * viewport.height));
  }
  const hi = page.getViewport({ scale: V.scale * q, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(hi.width);
  canvas.height = Math.floor(hi.height);
  if (!p.rendered) {
    const previous = p.el.querySelector("canvas");
    if (previous) previous.replaceWith(canvas);
    else p.el.prepend(canvas);
  }
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport: hi }).promise;
  return canvas;
}

async function renderPage(p) {
  const doc = V.doc;
  const token = V.token;
  p.busy = true;
  try {
    const page = await doc.pdf.getPage(p.num);
    const rotation = (page.rotate + V.rotation) % 360;
    const viewport = page.getViewport({ scale: V.scale, rotation });
    const canvas = await paintCanvas(p, page, viewport, rotation);
    if (V.doc !== doc || token !== V.token) return;
    if (!p.rendered && p.num === 1) loadSizes();

    const content = await page.getTextContent();
    const layer = document.createElement("div");
    layer.className = "textLayer";
    const textDivs = [];
    const textStr = [];
    await pdfjsLib.renderTextLayer({
      textContentSource: content,
      container: layer,
      viewport,
      textDivs,
      textContentItemsStr: textStr,
    }).promise;
    const links = await buildLinks(page, viewport);
    const forms =
      typeof buildForms === "function"
        ? await buildForms(p.num, viewport)
        : null;
    if (V.doc !== doc || token !== V.token) return;

    p.el
      .querySelectorAll(LAYER_SELECTOR)
      .forEach((n) => n !== canvas && n.remove());
    if (!canvas.isConnected) p.el.prepend(canvas);
    canvas.after(...[layer, links, forms].filter(Boolean));
    Object.assign(p, { textDivs, textStr, rendered: true, stale: false });
    V.emit("rendered", p);
  } finally {
    p.busy = false;
    if (!p.want) {
      if (p.rendered) release(p);
      else p.el.querySelector("canvas")?.remove();
    }
  }
}

function release(p) {
  if (!p || !p.rendered || p.want) return;
  p.el.querySelectorAll(LAYER_SELECTOR).forEach((n) => n.remove());
  Object.assign(p, { rendered: false, textDivs: null, textStr: null });
}

/* Clickable areas for the page's own link annotations. */
async function buildLinks(page, viewport) {
  const box = document.createElement("div");
  box.className = "links";
  const annots = await page.getAnnotations({ intent: "display" });
  for (const a of annots) {
    if (a.subtype !== "Link") continue;
    const url = a.url || a.unsafeUrl;
    if (!(a.dest || a.action || /^(https?:|mailto:)/i.test(url || "")))
      continue;
    const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect);
    const link = document.createElement("a");
    link.style.cssText = `left:${Math.min(x1, x2)}px;top:${Math.min(y1, y2)}px;width:${Math.abs(x2 - x1)}px;height:${Math.abs(y2 - y1)}px`;
    if (url) {
      link.href = url;
      link.title = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    } else {
      link.href = "#";
      link.onclick = (e) => {
        e.preventDefault();
        goToDestination(a.dest);
      };
    }
    box.append(link);
  }
  return box;
}

/* A named or explicit destination -> scroll there. */
async function goToDestination(dest) {
  if (!V.doc || !dest) return;
  try {
    const explicit =
      typeof dest === "string" ? await V.doc.pdf.getDestination(dest) : dest;
    if (!explicit) return;
    const ref = explicit[0];
    const index =
      typeof ref === "object" ? await V.doc.pdf.getPageIndex(ref) : ref;
    const p = V.pages[index];
    if (!p) return;
    const page = await V.doc.pdf.getPage(index + 1);
    const view = page.getViewport({ scale: 1 });
    const y = /^(XYZ|FitH|FitBH)$/.test(explicit[1]?.name)
      ? (explicit[3] ?? explicit[2])
      : null;
    const frac =
      y == null
        ? 0
        : clamp((page.view[3] - y) / (page.view[3] - page.view[1]), 0, 1);
    goToPage(index + 1, V.rotation === 0 && view.rotation === 0 ? frac : 0);
  } catch (e) {
    console.warn("bad destination", e);
  }
}
