/* DevTools panel: scrollbars for its scrolling areas, drawn like the browser's own in pages: a thin
   accent thumb that shows while scrolling, widens under the pointer and fades out. The native bars
   are hidden in devtools.css. */
"use strict";

(() => {
  const HIDE_MS = 900;
  const MIN_THUMB = 40;
  const INSET = 2;

  /** One bar per axis; `target` is the element it currently follows. */
  const bars = { y: makeBar("y"), x: makeBar("x") };
  const pending = new Set();
  const flush = perFrame(() => {
    for (const target of pending) update(target);
    pending.clear();
  });
  let drag = null;

  function makeBar(axis) {
    const bar = h("div", "dt-sb dt-sb-" + axis);
    bar.target = null;
    bar.length = 0;
    bar.timer = 0;
    bar.hovered = false;
    bar.addEventListener("pointerenter", () => {
      bar.hovered = true;
      clearTimeout(bar.timer);
    });
    bar.addEventListener("pointerleave", () => {
      bar.hovered = false;
      fadeLater(bar);
    });
    bar.addEventListener("pointerdown", (event) => startDrag(event, bar));
    bar.addEventListener("pointermove", moveDrag);
    bar.addEventListener("pointerup", endDrag);
    bar.addEventListener("pointercancel", endDrag);
    document.body.append(bar);
    return bar;
  }

  function fadeLater(bar) {
    clearTimeout(bar.timer);
    bar.timer = setTimeout(() => {
      if (bar.hovered || (drag && drag.bar === bar)) return;
      bar.classList.remove("on");
      bar.target = null;
    }, HIDE_MS);
  }

  /** The thumb's length and offset along the track for `target` (null when nothing scrolls). */
  function measure(target, vertical) {
    const view = vertical ? target.clientHeight : target.clientWidth;
    const total = vertical ? target.scrollHeight : target.scrollWidth;
    const at = vertical ? target.scrollTop : target.scrollLeft;
    const room = total - view;
    if (!view || room <= 1) return null;
    const length = Math.min(
      view,
      Math.max(MIN_THUMB, Math.round((view * view) / total)),
    );
    const offset = (at / room) * (view - length);
    return { length, offset, view, room };
  }

  function update(target) {
    const rect = target.getBoundingClientRect();
    for (const [axis, bar] of Object.entries(bars)) {
      const vertical = axis === "y";
      if (bar.target && bar.target !== target) continue;
      const m = measure(target, vertical);
      if (!m) {
        if (bar.target === target) hide(bar);
        continue;
      }
      bar.target = target;
      bar.length = m.length;
      bar.room = m.room;
      bar.view = m.view;
      if (vertical) {
        Object.assign(bar.style, {
          top: rect.top + m.offset + "px",
          height: m.length + "px",
          right: window.innerWidth - (rect.right - INSET) + "px",
        });
      } else {
        Object.assign(bar.style, {
          left: rect.left + m.offset + "px",
          width: m.length + "px",
          bottom: window.innerHeight - (rect.bottom - INSET) + "px",
        });
      }
      bar.classList.add("on");
      fadeLater(bar);
    }
  }

  function hide(bar) {
    clearTimeout(bar.timer);
    bar.classList.remove("on");
    bar.target = null;
  }

  function startDrag(event, bar) {
    if (event.button !== 0 || !bar.target) return;
    event.preventDefault();
    bar.setPointerCapture(event.pointerId);
    bar.classList.add("drag");
    const vertical = bar === bars.y;
    const t = bar.target;
    drag = {
      bar,
      id: event.pointerId,
      start: vertical ? event.clientY : event.clientX,
      at: vertical ? t.scrollTop : t.scrollLeft,
    };
  }

  /** The content moves by the same share of its length as the thumb moved. */
  function moveDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const { bar } = drag;
    const t = bar.target;
    const vertical = bar === bars.y;
    const track = bar.view - bar.length;
    if (!t || track <= 0) return;
    const delta = (vertical ? event.clientY : event.clientX) - drag.start;
    const to = drag.at + (delta * bar.room) / track;
    if (vertical) t.scrollTop = to;
    else t.scrollLeft = to;
  }

  function endDrag(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const { bar } = drag;
    drag = null;
    bar.classList.remove("drag");
    fadeLater(bar);
  }

  /** Scroll events do not bubble, so they are caught in the capture phase. */
  document.addEventListener(
    "scroll",
    (event) => {
      if (!(event.target instanceof Element)) return;
      pending.add(event.target);
      flush();
    },
    { capture: true, passive: true },
  );
  window.addEventListener("resize", () => {
    for (const bar of Object.values(bars))
      if (bar.target) pending.add(bar.target);
    flush();
  });
})();
