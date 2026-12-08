/* settings: moving between tabs with a horizontal swipe. A trackpad's two-finger swipe arrives as
   wheel events, a touch screen's swipe as pointer events. Vertical scrolling is never taken, and
   a drag on a slider, a field or a list of shortcuts is left alone. */

/* The horizontal distance that counts as a swipe, in CSS pixels. */
const SWIPE_PX = 56;
/* A wheel gesture ends after this much quiet time; a swipe then starts a new count. */
const SWIPE_GAP_MS = 180;
/* Controls that take horizontal drags or keys of their own: sliders and fields, and the key capture.
   Buttons, switches and cards do not, so a swipe that starts on one still changes the tab. */
const SWIPE_IGNORE = "input, select, textarea, [contenteditable], .sc-key";

/* Calls `step(-1)` or `step(1)` once per swipe on `target`. */
function attachSettingsSwipe(target, step) {
  let sum = 0;
  let locked = false;
  let endTimer = 0;
  const fire = (dir) => {
    locked = true;
    sum = 0;
    step(dir);
  };
  target.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      if (e.target.closest && e.target.closest(SWIPE_IGNORE)) return;
      clearTimeout(endTimer);
      endTimer = setTimeout(() => {
        sum = 0;
        locked = false;
      }, SWIPE_GAP_MS);
      if (locked) return;
      sum += e.deltaX;
      if (Math.abs(sum) >= SWIPE_PX) fire(sum > 0 ? 1 : -1);
    },
    { passive: true },
  );

  let touch = null;
  const forget = () => {
    touch = null;
  };
  target.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || e.target.closest(SWIPE_IGNORE)) return;
    touch = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  target.addEventListener("pointermove", (e) => {
    if (!touch || e.pointerId !== touch.id) return;
    const dx = e.clientX - touch.x;
    const dy = e.clientY - touch.y;
    if (Math.abs(dy) > Math.abs(dx)) return forget();
    if (Math.abs(dx) < SWIPE_PX) return;
    forget();
    step(dx < 0 ? 1 : -1);
  });
  target.addEventListener("pointerup", forget);
  target.addEventListener("pointercancel", forget);
}
