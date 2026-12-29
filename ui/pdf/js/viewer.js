/* The viewer: continuous scrolling pages, lazy rendering, zoom, rotation, links. */
"use strict";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js";

const PAGE_GAP = 12;
const PAD = 16;
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 8;
/* A canvas above this many pixels is rendered at lower resolution. */
const CANVAS_MAX_PIXELS = 24e6;
const RENDER_CONCURRENCY = 2;
const PLACEHOLDER_PAGE = { w: 612, h: 792 }; // US Letter until the real sizes arrive
const SIZE_BATCH = 24;
const ZOOM_RERENDER_MS = 90;
const RESIZE_RERENDER_MS = 120;
const WHEEL_ZOOM_RATE = 0.0025;

const V = {
  doc: null, // {name, bytes, pdf, n, password, source}
  pages: [], // {num, el, w, h, top, rendered, want, busy, canvas, text, textDivs, textStr}
  tops: [],
  zoomMode: "width", // "width" | "page" | number
  scale: 1,
  rotation: 0,
  current: 1,
  token: 0,
  queue: [],
  active: 0,
  handlers: {},
  textCache: new Map(),
  on(evt, fn) {
    (this.handlers[evt] ||= []).push(fn);
  },
  emit(evt, ...a) {
    (this.handlers[evt] || []).forEach((fn) => fn(...a));
  },
};
let sizesDoc = null;
const scrollBox = () => $("scroll");
const natural = (p) =>
  V.rotation % 180 ? { w: p.h, h: p.w } : { w: p.w, h: p.h };

async function openDocument(bytes, name, source) {
  const task = pdfjsLib.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
  });
  let password = "";
  let cancelled = false;
  task.onPassword = async (update, reason) => {
    const wrong = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
    const pw = await askPassword(name, wrong);
    if (pw == null) {
      cancelled = true;
      return task.destroy();
    }
    password = pw;
    update(pw);
  };
  let pdf;
  try {
    pdf = await task.promise;
  } catch (e) {
    throw cancelled ? new Error("cancelled") : e;
  }
  closeDocument();
  V.doc = { name, bytes, pdf, n: pdf.numPages, password, source };
  V.rotation = 0;
  V.current = 1;
  document.title = name;
  buildPages();
  V.emit("doc", V.doc);
}
function closeDocument() {
  if (!V.doc) return;
  V.token++;
  V.queue = [];
  io.disconnect();
  far.disconnect();
  V.doc.pdf.destroy().catch(() => {});
  V.doc = null;
  V.pages = [];
  V.textCache.clear();
  $("pages").replaceChildren();
}

const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const p = e.target.__page;
      p.want = e.isIntersecting;
      if (p.want) enqueue(p);
    }
  },
  { root: document.getElementById("scroll"), rootMargin: "100% 0px" },
);
const far = new IntersectionObserver(
  (entries) => {
    for (const e of entries) if (!e.isIntersecting) release(e.target.__page);
  },
  { root: document.getElementById("scroll"), rootMargin: "400% 0px" },
);

function buildPages() {
  const holder = $("pages");
  io.disconnect();
  far.disconnect();
  holder.replaceChildren();
  V.pages = [];
  for (let i = 1; i <= V.doc.n; i++) {
    const el = document.createElement("div");
    el.className = "pg";
    el.dataset.page = i;
    const p = {
      num: i,
      el,
      w: PLACEHOLDER_PAGE.w,
      h: PLACEHOLDER_PAGE.h,
      rendered: false,
      want: false,
      busy: false,
    };
    el.__page = p;
    V.pages.push(p);
    holder.append(el);
    if (typeof Ann !== "undefined") Ann.mount(p);
  }
  V.doc.pdf.getPage(1).then((page) => {
    const v = page.getViewport({ scale: 1 });
    V.pages.forEach((p) => ((p.w = v.width), (p.h = v.height)));
    relayout();
    V.emit("sizes");
    V.pages.forEach((p) => (io.observe(p.el), far.observe(p.el)));
  });
}

/* Real page sizes arrive in the background; pages are laid out again when any differ. */
async function loadSizes() {
  const doc = V.doc;
  if (!doc || sizesDoc === doc) return;
  sizesDoc = doc;
  for (let start = 1; start <= doc.n; start += SIZE_BATCH) {
    const batch = [];
    for (let i = start; i < start + SIZE_BATCH && i <= doc.n; i++)
      batch.push(doc.pdf.getPage(i));
    const pages = await Promise.all(batch).catch(() => null);
    if (V.doc !== doc || !pages) return;
    let changed = false;
    pages.forEach((page, k) => {
      const v = page.getViewport({ scale: 1 });
      const p = V.pages[start - 1 + k];
      if (
        p &&
        (Math.abs(p.w - v.width) > 0.5 || Math.abs(p.h - v.height) > 0.5)
      ) {
        p.w = v.width;
        p.h = v.height;
        changed = true;
      }
    });
    if (changed) {
      relayout(true);
      V.emit("sizes");
    }
  }
}

function fitScale(mode) {
  const box = scrollBox();
  const widest = Math.max(...V.pages.map((p) => natural(p).w));
  const byWidth = (box.clientWidth - PAD * 2) / widest;
  if (mode === "width") return byWidth;
  const n = natural(V.pages[clamp(V.current - 1, 0, V.pages.length - 1)]);
  return Math.min(byWidth, (box.clientHeight - PAD * 2) / n.h);
}

/* Sizes and positions every page. With `keep`, the page at the top of the view stays there. */
function relayout(keep) {
  if (!V.doc || !V.pages.length) return;
  const box = scrollBox();
  const anchor = keep ? anchorAt(box.scrollTop) : null;
  V.scale = clamp(
    typeof V.zoomMode === "number" ? V.zoomMode : fitScale(V.zoomMode),
    ZOOM_MIN,
    ZOOM_MAX,
  );
  // In full screen the pages sit one after another with no margin, and the space above the first and below the
  // last page is only background: half the view on each side, so any page can be centred (see showPresentPage).
  const presenting = !!document.fullscreenElement;
  const gap = presenting ? 0 : PAGE_GAP;
  const edge = presenting ? box.clientHeight / 2 : PAD;
  let y = edge;
  V.tops = V.pages.map((p) => {
    const n = natural(p);
    p.el.style.width = n.w * V.scale + "px";
    p.el.style.height = n.h * V.scale + "px";
    p.el.style.setProperty("--scale-factor", V.scale);
    const top = y;
    y += n.h * V.scale + gap;
    if (presenting) p.el.style.top = top + "px";
    else p.el.style.top = "";
    return top;
  });
  $("pages").style.height = y - gap + edge + "px";
  if (document.fullscreenElement) showPresentPage(presentPage);
  else if (anchor)
    box.scrollTop =
      V.tops[anchor.i] + anchor.f * natural(V.pages[anchor.i]).h * V.scale;
  V.emit("zoom", V.scale);
}
function anchorAt(scrollTop) {
  const i = pageAt(scrollTop);
  const h = natural(V.pages[i]).h * V.scale;
  return { i, f: clamp((scrollTop - V.tops[i]) / h, 0, 1) };
}
/* Index of the page under a scroll position (binary search over cached tops). */
function pageAt(y) {
  let lo = 0;
  let hi = V.tops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (V.tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

let rerenderTimer = 0;
function setZoom(mode) {
  V.zoomMode =
    typeof mode === "number" ? clamp(mode, ZOOM_MIN, ZOOM_MAX) : mode;
  relayout(true);
  clearTimeout(rerenderTimer);
  rerenderTimer = setTimeout(rerenderAll, ZOOM_RERENDER_MS);
}
const zoomBy = (factor) => setZoom(V.scale * factor);
function rotateView(deg) {
  if (typeof Ann !== "undefined" && Ann.active)
    return toast("Finish editing before rotating the view.");
  V.rotation = (V.rotation + deg + 360) % 360;
  relayout(true);
  rerenderAll();
}
function rerenderAll() {
  V.token++;
  V.queue = [];
  for (const p of V.pages) if (p.rendered || p.want) p.stale = true;
  for (const p of V.pages) if (p.want) enqueue(p);
}
function goToPage(n, frac = 0) {
  if (!V.doc) return;
  if (document.fullscreenElement) return showPresentPage(Math.round(n));
  const i = clamp(Math.round(n) - 1, 0, V.pages.length - 1);
  scrollBox().scrollTop =
    V.tops[i] - PAD + frac * natural(V.pages[i]).h * V.scale;
}
function updateCurrent() {
  if (!V.doc || !V.tops.length) return;
  if (document.fullscreenElement) return presentFollow();
  const box = scrollBox();
  const i = pageAt(box.scrollTop + box.clientHeight * 0.35) + 1;
  if (i !== V.current) {
    V.current = i;
    V.emit("page", i);
  }
}
let scrollQueued = false;
function onScroll() {
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    updateCurrent();
  });
}

function initViewerInput() {
  const box = scrollBox();
  box.addEventListener("scroll", onScroll, { passive: true });
  new ResizeObserver(() => {
    if (V.doc && typeof V.zoomMode === "string") {
      relayout(true);
      clearTimeout(rerenderTimer);
      rerenderTimer = setTimeout(rerenderAll, RESIZE_RERENDER_MS);
    }
  }).observe(box);
  // Ctrl + wheel and pinch zoom the document, not the whole window.
  box.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * WHEEL_ZOOM_RATE));
    },
    { passive: false },
  );
}
