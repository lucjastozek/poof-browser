/* Alt+arrows move a tab, folder or favorite without a pointer. */
let movedNote = false; // a move was sent: the redraw after it announces the new position

const unitsOf = (list) => {
  const out = [];
  for (const c of list.children) {
    if (c.classList.contains("split-pair"))
      c.querySelectorAll(":scope > .row").forEach((r) => out.push(r));
    else out.push(c);
  }
  return out;
};
const announceEdge = () => window.__announce("Can't move further");
const sendMove = (cmd) => {
  movedNote = true;
  send(cmd);
};

function reorderFavorite(it, dir, horizontal) {
  if (!horizontal) return;
  const ids = S.favorites.map((t) => t.id);
  const q = ids.indexOf(it.dataset.id) + dir;
  if (q < 0 || q >= ids.length) return announceEdge();
  return sendMove({ cmd: "move_tab", id: it.dataset.id, to: "fav", index: q });
}

function reorderFolder(it, dir, listEl) {
  const inPinned = listEl.id === "pinned";
  const units = unitsOf(listEl);
  const p = units.indexOf(it.closest(".tab-folder")),
    q = p + dir;
  const id = it.dataset.folderId;
  if (q < 0)
    return inPinned
      ? announceEdge()
      : sendMove({
          cmd: "move_folder",
          id,
          to: "pinned",
          index: unitsOf($("pinned")).length,
        });
  if (q >= units.length)
    return inPinned
      ? sendMove({ cmd: "move_folder", id, to: "tab", index: 0 })
      : announceEdge();
  return sendMove({
    cmd: "move_folder",
    id,
    to: inPinned ? "pinned" : "tab",
    index: q,
  });
}

function reorderInFolder(it, dir) {
  const group = it.closest(".tab-folder");
  const rows = [
    ...it.closest(".folder-contents").querySelectorAll(":scope > .row"),
  ];
  const q = rows.indexOf(it) + dir;
  if (q < 0 || q >= rows.length) return announceEdge();
  return sendMove({
    cmd: "move_tab_to_folder",
    id: it.dataset.id,
    folder_id: group.dataset.folderId,
    index: q,
  });
}

function reorderTopLevel(it, dir, listEl) {
  const inPinned = listEl.id === "pinned";
  const units = unitsOf(listEl);
  const p = units.indexOf(it),
    q = p + dir;
  if (q < 0)
    return inPinned
      ? announceEdge()
      : sendMove({
          cmd: "move_tab",
          id: it.dataset.id,
          to: "pinned",
          index: 9999,
        });
  if (q >= units.length)
    return inPinned
      ? sendMove({ cmd: "move_tab", id: it.dataset.id, to: "tab", index: 0 })
      : announceEdge();
  const next = units[q];
  if (next.dataset.fileId) return announceEdge(); // pinned files keep their own order
  if (next.classList.contains("tab-folder"))
    // The folder steps over the tab instead: its order is a position in the mixed list.
    return sendMove({
      cmd: "move_folder",
      id: next.dataset.folderId,
      to: inPinned ? "pinned" : "tab",
      index: p,
    });
  const peers = (inPinned ? S.pinned.filter((t) => !t.folder_id) : S.tabs)
    .map((t) => t.id)
    .filter((id) => id !== it.dataset.id);
  const at = peers.indexOf(next.dataset.id);
  sendMove({
    cmd: "move_tab",
    id: it.dataset.id,
    to: inPinned ? "pinned" : "tab",
    index: dir > 0 ? at + 1 : at,
  });
}

function reorderItem(it, dir, horizontal) {
  if (it.classList.contains("tile"))
    return reorderFavorite(it, dir, horizontal);
  if (horizontal) return;
  if (it.classList.contains("live-item") || it.dataset.fileId) return;
  const listEl = it.closest("#pinned,#tabs");
  if (!listEl) return;
  if (it.classList.contains("folder-head"))
    return reorderFolder(it, dir, listEl);
  if (it.closest(".folder-contents")) return reorderInFolder(it, dir);
  return reorderTopLevel(it, dir, listEl);
}
