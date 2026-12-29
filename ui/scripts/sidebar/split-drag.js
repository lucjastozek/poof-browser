/* Dragging a tab: onto the page to split it, into the favorites, pinned tabs, the tab list or a folder. */
const splitDrop = el("div", "split-drop");
const splitZone = el("div", "split-drop-zone");
splitDrop.hidden = true;
splitDrop.append(splitZone);
document.body.append(splitDrop);
const CONTENT_TOP_PX = 40; // below the title bar
const CONTENT_INSET_PX = 8;
const GHOST_HALF_H = 17; // half the drag ghost's height: the pointer grabs it at its middle
let splitSide = null;
let pagesHidden = false;
function contentBounds() {
  const left =
    S && S.sidebar_collapsed ? 0 : $("side").getBoundingClientRect().right;
  return {
    x: left + CONTENT_INSET_PX,
    y: CONTENT_TOP_PX,
    w: innerWidth - left - 2 * CONTENT_INSET_PX,
    h: innerHeight - CONTENT_TOP_PX - CONTENT_INSET_PX,
  };
}
function splitTarget(x, y, d) {
  if (d.kind === "folder" || !S || !S.active || d.id === S.active) return null;
  if (x <= $("side").getBoundingClientRect().right) return null;
  const b = contentBounds();
  if (x < b.x || x > b.x + b.w || y < b.y || y > b.y + b.h) return null;
  const dx = (x - b.x) / b.w - 0.5,
    dy = (y - b.y) / b.h - 0.5;
  if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? "left" : "right";
  return dy < 0 ? "top" : "bottom";
}
function setSplitPreview(side) {
  if (side === splitSide) return;
  splitSide = side;
  if (side && !pagesHidden) {
    pagesHidden = true;
    send({ cmd: "tab_drag", active: true }); // hide the native page so the preview is visible
  } else if (!side && pagesHidden) {
    pagesHidden = false;
    send({ cmd: "tab_drag", active: false });
  }
  if (!side) {
    splitDrop.hidden = true;
    return;
  }
  const b = contentBounds(),
    g = 8;
  Object.assign(splitDrop.style, {
    left: b.x + "px",
    top: b.y + "px",
    width: b.w + "px",
    height: b.h + "px",
  });
  const half = (n) => (n - g) / 2;
  const z = {
    left: { left: 0, top: 0, width: half(b.w), height: b.h },
    right: { left: half(b.w) + g, top: 0, width: half(b.w), height: b.h },
    top: { left: 0, top: 0, width: b.w, height: half(b.h) },
    bottom: { left: 0, top: half(b.h) + g, width: b.w, height: half(b.h) },
  }[side];
  for (const k in z) splitZone.style[k] = z[k] + "px";
  splitDrop.hidden = false;
}

function autoScrollPane(y) {
  const pane = $("pane"),
    pr = pane.getBoundingClientRect();
  if (y < pr.top + 28) pane.scrollTop -= 8;
  else if (y > pr.bottom - 28) pane.scrollTop += 8;
}

function showIndicator(box) {
  const ind = $("ind");
  ind.hidden = !box;
  if (box)
    Object.assign(ind.style, {
      left: box.left + "px",
      top: box.top + "px",
      width: box.width + "px",
      height: box.height + "px",
    });
}

function setSplitDrop(d, side) {
  d.zone = "split:" + side;
  d.idx = 0;
  showIndicator(null);
  $("line").classList.remove("hot");
}

// The middle of another tab row (not the edges) is a split target.
function splitTabHit(d, x, y) {
  if (d.kind === "folder") return null;
  const hit = document.elementFromPoint(x, y)?.closest(".row");
  if (!hit || !hit.dataset.id || hit.dataset.id === d.id) return null;
  const rr = hit.getBoundingClientRect();
  const rel = (y - rr.top) / rr.height;
  return rel > 0.28 && rel < 0.72 ? hit : null;
}

function markSplitTab(d, hit) {
  hit.classList.add("split-target");
  d.zone = "splittab:" + hit.dataset.id;
  d.idx = 0;
  showIndicator(null);
  $("line").classList.remove("hot");
  $("pinned").classList.remove("hot-zone");
  $("favs").classList.remove("hot-zone");
  $("lineLbl").textContent = "Release to split";
}

function listZoneAt(x, y) {
  const sideBounds = $("side").getBoundingClientRect();
  if (
    x > sideBounds.right ||
    x < sideBounds.left ||
    y < sideBounds.top ||
    y > sideBounds.bottom
  )
    return null; // left the sidebar: cancel
  const fr = $("favs").getBoundingClientRect(),
    lr = $("line").getBoundingClientRect(),
    pr = $("pane").getBoundingClientRect();
  if (overRect(fr, x, y, 4) && y < pr.top - 4) return "fav";
  if (
    overRect($("pinned").getBoundingClientRect(), x, y, 8) ||
    y < lr.top + lr.height / 2
  )
    return "pinned";
  return "tab";
}

function favDropSlot(d, x, y) {
  let idx = 0;
  const tiles = [...$("favs").children].filter((c) => c !== d.row);
  tiles.forEach((c) => {
    const r = c.getBoundingClientRect();
    if (
      r.bottom < y ||
      (y <= r.bottom && y >= r.top && r.left + r.width / 2 < x)
    )
      idx++;
  });
  const ref = tiles[idx] || tiles[tiles.length - 1],
    after = !tiles[idx];
  let box = null;
  if (ref) {
    const r = ref.getBoundingClientRect();
    box = {
      left: after ? r.right + 2 : r.left - 4,
      top: r.top + 4,
      width: 2,
      height: r.height - 8,
    };
  }
  return { idx, box };
}

function listDropSlot(d, y, listId) {
  const list = $(listId);
  const dragged = d.kind === "folder" ? d.row.parentElement : d.row;
  let idx = 0;
  [...list.children]
    .filter((c) => c !== dragged)
    .forEach((c) => {
      const r = c.getBoundingClientRect();
      if (r.top + r.height / 2 < y)
        idx += c.classList.contains("split-pair")
          ? c.querySelectorAll(":scope > .row:not(.lift)").length
          : 1;
    });
  const lb = list.getBoundingClientRect();
  return {
    idx,
    box: { left: lb.left + 6, top: y, width: lb.width - 12, height: 2 },
  };
}

// Over a folder's tabs the insertion line goes between them; over its header the drop goes at the end.
function folderDropSlot(d, x, y) {
  if (d.kind === "folder") return null;
  const group = document.elementFromPoint(x, y)?.closest(".tab-folder");
  const head = group?.querySelector(".folder-head");
  if (!head?.dataset.folderId || head.dataset.live) return null;
  const zone = "folder:" + head.dataset.folderId;
  const contents = group.querySelector(".folder-contents");
  const rows = [...contents.children].filter((c) => c !== d.row);
  if (y <= head.getBoundingClientRect().bottom || !rows.length)
    return { zone, idx: rows.length, box: null };
  const idx = rows.filter((c) => {
    const r = c.getBoundingClientRect();
    return r.top + r.height / 2 < y;
  }).length;
  const ref = rows[idx];
  const r = (ref || rows[rows.length - 1]).getBoundingClientRect();
  const cb = contents.getBoundingClientRect();
  return {
    zone,
    idx,
    box: {
      left: cb.left + 6,
      top: ref ? r.top : r.bottom,
      width: cb.width - 12,
      height: 2,
    },
  };
}

function listDrop(d, x, y) {
  const folder = folderDropSlot(d, x, y);
  if (folder) return folder;
  const zone = listZoneAt(x, y);
  if (zone === "fav") return { zone, ...favDropSlot(d, x, y) };
  if (zone === "pinned") return { zone, ...listDropSlot(d, y, "pinned") };
  if (zone === "tab") return { zone, ...listDropSlot(d, y, "tabs") };
  return { zone: null, idx: 0, box: null };
}

function dropLabel(d, zone) {
  if (zone && zone.startsWith("folder:")) return "Add to folder";
  if (d.kind === "folder") return "Move folder";
  if (zone === "pinned") return "Release to pin";
  return d.kind === "fav" ? "Release to unfavorite" : "Release to unpin";
}

function applyListDrop(d, drop) {
  const { zone } = drop;
  d.zone = zone;
  d.idx = drop.idx;
  showIndicator(drop.box);
  const free = (n) => ![...$(n).children].some((c) => c !== d.row);
  $("pinned").classList.toggle("hot-zone", zone === "pinned" && free("pinned"));
  $("favs").classList.toggle("hot-zone", zone === "fav" && free("favs"));
  document
    .querySelectorAll(".folder-head")
    .forEach((h) =>
      h.classList.toggle(
        "drop-target",
        zone === "folder:" + h.dataset.folderId,
      ),
    );
  const changing =
    (zone === "pinned" && d.kind !== "pin") ||
    (zone === "tab" && d.kind !== "tab");
  $("line").classList.toggle("hot", changing);
  $("lineLbl").textContent = dropLabel(d, zone);
}

function updateDrag(ev) {
  const d = drag,
    x = ev.clientX,
    y = ev.clientY;
  if (!d) return;
  // A folder that holds files, dragged out toward the page, takes its files along: the drag
  // becomes a native one, so they can be dropped into a mail, a page or a folder on disk.
  if (
    d.kind === "folder" &&
    d.files &&
    x > $("side").getBoundingClientRect().right + 24
  ) {
    endDrag(false);
    send({ cmd: "drag_files", folder_id: d.id });
    return;
  }
  dragFollow(d, x - d.ox, y - GHOST_HALF_H);
  autoScrollPane(y);
  const over = splitTarget(x, y, d);
  setSplitPreview(over);
  if (over) return setSplitDrop(d, over);
  document
    .querySelectorAll(".row.split-target")
    .forEach((r) => r.classList.remove("split-target"));
  const hit = splitTabHit(d, x, y);
  if (hit) return markSplitTab(d, hit);
  applyListDrop(d, listDrop(d, x, y));
}
function sendDrop(d) {
  if (d.zone.startsWith("splittab:"))
    return send({
      cmd: "split_tab",
      id: d.id,
      target: d.zone.slice(9),
      stacked: false,
      first: false,
    });
  if (d.zone.startsWith("split:")) {
    // Dropped on a page edge: split with the visible tab.
    const side = d.zone.slice(6);
    return send({
      cmd: "split_tab",
      id: d.id,
      stacked: side === "top" || side === "bottom",
      first: side === "left" || side === "top",
    });
  }
  if (d.kind === "folder") {
    if (d.zone === "pinned" || d.zone === "tab")
      send({ cmd: "move_folder", id: d.id, to: d.zone, index: d.idx });
    return;
  }
  if (d.zone.startsWith("folder:"))
    return send({
      cmd: "move_tab_to_folder",
      id: d.id,
      folder_id: d.zone.slice(7),
      index: d.idx,
    });
  const to = d.zone === "pinned" ? "pinned" : d.zone === "fav" ? "fav" : "tab";
  send({ cmd: "move_tab", id: d.id, to, index: d.idx });
}

function clearDragUi() {
  document.body.classList.remove("dragging");
  showIndicator(null);
  $("line").classList.remove("hot");
  $("pinned").classList.remove("hot-zone");
  $("favs").classList.remove("hot-zone");
  document
    .querySelectorAll(".row.split-target")
    .forEach((r) => r.classList.remove("split-target"));
  document
    .querySelectorAll(".folder-head")
    .forEach((h) => h.classList.remove("drop-target"));
}

function endDrag(drop) {
  const d = drag;
  if (!d) return;
  drag = null;
  const landed = !!(drop && d.zone);
  dragSettle(d, landed);
  if (landed && d.zone === "pinned" && d.kind !== "pin") window.__feedback();
  clearDragUi();
  if (landed) sendDrop(d);
  setSplitPreview(null);
  if (pending) {
    const p = pending;
    pending = null;
    window.__setState(p);
  }
}
addEventListener(
  "keydown",
  (e) => {
    if (e.key === "Escape" && drag) {
      e.preventDefault();
      endDrag(false);
    }
  },
  true,
);
