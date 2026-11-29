/* Title bar gestures, shared by the main window and popup windows.
   A press only starts a window move once the pointer has really travelled. Starting the move on
   press hands the mouse to the system's move loop, which swallows the second click of a
   double-click, so it never reaches the page as a dblclick and the bar cannot maximize.
   Double-clicking an empty part of the bar fits the window to the screen (maximize, or restore). */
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
