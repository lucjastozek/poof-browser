/* Drag the sidebar's right edge to resize it. The width follows the pointer on a stiff spring, pulling past
   the limits is rubber-banded, and a flick to the left collapses the sidebar. In the peek overlay of a
   collapsed sidebar the same handle expands it. The native view is relaid out at most once per frame; only
   the final width is written to disk. */
const RESIZE_MIN = 180,
  RESIZE_MAX = 480,
  FLICK_COLLAPSE = 0.9, // px/ms to the left
  FLICK_EXPAND = 0.6; // px/ms to the right
const RUBBER_PX = 56; // how far a pull past a limit can stretch
const KEY_RESIZE_STEP = 12;
const resizeHandle = $("side-resize");
let sidebarWidth = 280;
let resizingSidebar = false;
let resizePointerId = null;
let resizeFrame = 0;
let resizeSpring = null;
let resizeRaw = 280;
let resizeVel = 0; // px per ms, smoothed
let resizeLast = { x: 0, t: 0 };
let resizePeek = null; // { x0 } while pulling a collapsed sidebar open
const rubber = (over) => RUBBER_PX * (1 - 1 / ((over * 0.5) / RUBBER_PX + 1));
const rubberBand = (w) =>
  w < RESIZE_MIN
    ? RESIZE_MIN - rubber(RESIZE_MIN - w)
    : w > RESIZE_MAX
      ? RESIZE_MAX + rubber(w - RESIZE_MAX)
      : w;
/* `visual` may stray past the limits (the rubber band); the native width never does. */
function applySidebarWidth(width, persist = false, visual = width) {
  sidebarWidth = Math.max(RESIZE_MIN, Math.min(RESIZE_MAX, width));
  document.documentElement.style.setProperty("--sidebar-width", `${visual}px`);
  if (persist) {
    if (resizeFrame) {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = 0;
    }
    send({ cmd: "sidebar_width", width: sidebarWidth, persist: true });
    return;
  }
  if (!resizeFrame) {
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      send({ cmd: "sidebar_width", width: sidebarWidth, persist: false });
    });
  }
}
function endResizeSpring() {
  resizingSidebar = false;
  resizeSpring = null;
  document.body.classList.remove("resizing-sidebar");
  applySidebarWidth(sidebarWidth, true);
}
resizeHandle.addEventListener("pointerdown", (e) => {
  const peek = document.body.classList.contains("peek");
  if (
    e.button !== 0 ||
    document.body.classList.contains("compact") ||
    (document.body.classList.contains("collapsed") && !peek)
  )
    return;
  e.preventDefault();
  if (resizeSpring) resizeSpring.stop(); // grabbed again while it was still settling
  resizingSidebar = true;
  resizePointerId = e.pointerId;
  resizeVel = 0;
  resizeLast = { x: e.clientX, t: e.timeStamp };
  resizeRaw = e.clientX;
  resizePeek = peek ? { x0: e.clientX } : null;
  resizeHandle.setPointerCapture(e.pointerId);
  if (peek) return;
  document.body.classList.add("resizing-sidebar");
  resizeSpring = spring({
    k: 1100,
    c: 52,
    eps: 0.2,
    from: sidebarWidth,
    to: rubberBand(e.clientX),
    onUpdate: (x) => applySidebarWidth(x, false, x),
  });
});
resizeHandle.addEventListener("pointermove", (e) => {
  if (!resizingSidebar || e.pointerId !== resizePointerId) return;
  const dt = Math.max(1, e.timeStamp - resizeLast.t);
  resizeVel = resizeVel * 0.6 + ((e.clientX - resizeLast.x) / dt) * 0.4;
  resizeLast = { x: e.clientX, t: e.timeStamp };
  resizeRaw = e.clientX;
  if (resizeSpring) resizeSpring.go(rubberBand(resizeRaw));
});
function finishSidebarResize(e) {
  if (!resizingSidebar || (e && e.pointerId !== resizePointerId)) return;
  resizePointerId = null;
  // A pointer that stopped before lifting has no flick left in it.
  const v = e && e.timeStamp - resizeLast.t > 90 ? 0 : resizeVel;
  const cancelled = e && e.type === "pointercancel";
  if (resizePeek) {
    const pulled = resizeRaw - resizePeek.x0;
    resizePeek = null;
    resizingSidebar = false;
    if (!cancelled && (v > FLICK_EXPAND || pulled > 40))
      setSidebarCollapsed(false, true);
    return;
  }
  if (!cancelled && (v < -FLICK_COLLAPSE || resizeRaw < RESIZE_MIN * 0.65)) {
    // Flicked (or dragged) shut: snap back to the old width underneath while sliding out.
    resizeSpring.stop();
    const from = sidebarWidth;
    document.body.classList.remove("resizing-sidebar");
    resizingSidebar = false;
    resizeSpring = null;
    applySidebarWidth(from, true);
    setSidebarCollapsed(true);
    return;
  }
  // Settle on the nearest allowed width, bouncing if it was pulled past a limit.
  Object.assign(resizeSpring, BOUNCE, { eps: 0.2 });
  resizeSpring
    .go(Math.max(RESIZE_MIN, Math.min(RESIZE_MAX, resizeRaw)))
    .then(endResizeSpring);
}
resizeHandle.addEventListener("pointerup", finishSidebarResize);
resizeHandle.addEventListener("pointercancel", finishSidebarResize);
resizeHandle.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault();
  applySidebarWidth(
    sidebarWidth +
      (e.key === "ArrowRight" ? KEY_RESIZE_STEP : -KEY_RESIZE_STEP),
    true,
  );
});
