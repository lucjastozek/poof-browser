/* Editing layer: pointer interaction (draw, move, resize), part of annotate.js. */
"use strict";

const DRAG_SLOP_PX = 2; // a press must travel this far before it moves an item
const SAMPLE_GAP_PX = 1.5; // minimum distance between freehand points

function pagePoint(e, svg) {
  const r = svg.getBoundingClientRect();
  const p = V.pages[+svg.dataset.page - 1];
  return {
    x: ((e.clientX - r.left) / r.width) * p.w,
    y: ((e.clientY - r.top) / r.height) * p.h,
  };
}
function onDown(e) {
  if (!Ann.active || e.button !== 0) return;
  const svg = e.currentTarget;
  const page = +svg.dataset.page;
  const pt = pagePoint(e, svg);
  const handle = e.target.dataset?.handle;
  const hit = e.target.closest?.("[data-id]");
  const item = hit ? Ann.items.find((i) => i.id === +hit.dataset.id) : null;
  svg.setPointerCapture(e.pointerId);
  e.preventDefault();
  if (handle && selected()) {
    snapshot();
    drag = { kind: handle, page, start: pt, item: selected() };
    return;
  }
  if (Ann.tool === "select") {
    const prev = Ann.sel;
    Ann.sel = item ? item.id : null;
    if (prev !== Ann.sel) {
      const old = prev && Ann.items.find((i) => i.id === prev);
      if (old) draw(old.page);
      refreshBar();
    }
    draw(page);
    if (item) {
      snapshot();
      drag = {
        kind: "move",
        page,
        start: pt,
        item,
        orig: JSON.stringify(item),
        moved: false,
      };
    }
    return;
  }
  if (Ann.tool === "text") return startText(page, pt);
  if (Ann.tool === "edittext") return pickText(page, pt);
  if (Ann.tool === "editimage") return pickImage(page, pt);
  startShape(page, pt);
}
function startShape(page, pt) {
  const t = Ann.tool;
  const base = {
    page,
    color: t === "redact" ? Ann.redactColor : Ann.color,
    width: Ann.width,
  };
  snapshot();
  const item = { id: Ann.nextId++, type: t, ...base };
  if (t === "draw") item.pts = [[pt.x, pt.y]];
  else if (t === "line" || t === "arrow")
    Object.assign(item, { x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
  else Object.assign(item, { x: pt.x, y: pt.y, w: 0, h: 0 });
  // A highlight multiplies onto the page, so black or white ink would vanish or swamp the text.
  if (t === "highlight")
    item.color =
      Ann.color === "#111111" || Ann.color === "#ffffff"
        ? "#f5c518"
        : Ann.color;
  Ann.items.push(item);
  drag = { kind: "create", page, start: pt, item };
}

function onMove(e) {
  if (!drag)
    return (
      (Ann.tool === "edittext" && hoverText(e)) ||
      (Ann.tool === "editimage" && hoverImage(e))
    );
  const pt = pagePoint(e, e.currentTarget);
  const { item } = drag;
  const dx = pt.x - drag.start.x;
  const dy = pt.y - drag.start.y;
  switch (drag.kind) {
    case "move":
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_SLOP_PX / V.scale) return;
      drag.moved = true;
      Object.assign(item, JSON.parse(drag.orig));
      translate(item, dx, dy);
      break;
    case "create":
      resizeNew(item, pt, e.shiftKey);
      break;
    case "br": {
      const b = bbox(item);
      item.w = Math.max(4, pt.x - b.x);
      item.h =
        item.type === "image" ? item.w * item.ratio : Math.max(4, pt.y - b.y);
      break;
    }
    case "ep1":
      item.x1 = pt.x;
      item.y1 = pt.y;
      break;
    case "ep2":
      item.x2 = pt.x;
      item.y2 = pt.y;
      break;
  }
  draw(drag.page);
}
function translate(item, dx, dy) {
  if (item.type === "line" || item.type === "arrow") {
    item.x1 += dx;
    item.x2 += dx;
    item.y1 += dy;
    item.y2 += dy;
  } else if (item.type === "draw")
    item.pts = item.pts.map(([x, y]) => [x + dx, y + dy]);
  else {
    item.x += dx;
    item.y += dy;
    if (item.type === "replace") item.base += dy;
  }
}
function resizeNew(item, pt, shift) {
  const s = drag.start;
  if (item.type === "draw") {
    const last = item.pts[item.pts.length - 1];
    if (Math.hypot(pt.x - last[0], pt.y - last[1]) > SAMPLE_GAP_PX / V.scale)
      item.pts.push([pt.x, pt.y]);
  } else if (item.type === "line" || item.type === "arrow") {
    item.x2 = pt.x;
    item.y2 = pt.y;
    if (shift) {
      // Shift snaps the line to 45 degree steps.
      const a =
        Math.round(Math.atan2(pt.y - s.y, pt.x - s.x) / (Math.PI / 4)) *
        (Math.PI / 4);
      const len = Math.hypot(pt.x - s.x, pt.y - s.y);
      item.x2 = s.x + len * Math.cos(a);
      item.y2 = s.y + len * Math.sin(a);
    }
  } else {
    let w = pt.x - s.x;
    let h = pt.y - s.y;
    if (shift && item.type !== "highlight") {
      const m = Math.max(Math.abs(w), Math.abs(h));
      w = Math.sign(w || 1) * m;
      h = Math.sign(h || 1) * m;
    }
    Object.assign(item, {
      x: Math.min(s.x, s.x + w),
      y: Math.min(s.y, s.y + h),
      w: Math.abs(w),
      h: Math.abs(h),
    });
  }
}
function onUp(e) {
  if (!drag) return;
  const d = drag;
  drag = null;
  const { item } = d;
  if (d.kind === "create") {
    const b = bbox(item);
    const tiny = item.type !== "draw" && b.w < 3 && b.h < 3;
    if (tiny || (item.type === "draw" && item.pts.length < 2)) {
      Ann.items = Ann.items.filter((i) => i !== item);
      Ann.past.pop();
    } else {
      Ann.sel = item.id;
      setTool("select");
    }
  } else if (d.kind === "move" && !d.moved) Ann.past.pop();
  draw(d.page);
  refreshBar();
}
