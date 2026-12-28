/* Title bar gestures for the main and popup windows. A move starts only after real travel: starting it
   on press swallows the second click of a double-click, so the bar could never maximize. */
const TITLEBAR_DRAG_PX = 4; // client pixels of travel before a press becomes a window move
const TITLEBAR_NO_GESTURE =
  "button,input,textarea,select,a,[role=button],.window-controls";

/* `onDrag` runs once per press when the move starts; `onMaximize` runs on a double-click, and
   is optional for windows that must not maximize. */
function watchTitlebar(bar, { onDrag, onMaximize }) {
  let press = null;
  bar.addEventListener("pointerdown", (e) => {
    press =
      e.button === 0 && !e.target.closest(TITLEBAR_NO_GESTURE)
        ? { x: e.clientX, y: e.clientY }
        : null;
  });
  bar.addEventListener("pointermove", (e) => {
    if (!press || !(e.buttons & 1)) return;
    const travelled = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (travelled < TITLEBAR_DRAG_PX) return;
    press = null;
    onDrag();
  });
  const release = () => (press = null);
  bar.addEventListener("pointerup", release);
  bar.addEventListener("pointercancel", release);
  bar.addEventListener("dblclick", (e) => {
    if (onMaximize && !e.target.closest(TITLEBAR_NO_GESTURE)) onMaximize();
  });
}
