/* ---------- files in the sidebar ----------
   Files and folders from the computer can be pinned in the sidebar: loose in the pinned area or
   inside a folder. A click opens one; dragging one (or a whole folder, toward the page) starts a
   native drag, so it can be dropped into a mail, onto a web page's upload area or into a folder
   on disk. Files dropped on the sidebar are pinned where they land. */

const FILE_KINDS = {
  pdf: ["pdf"],
  img: [
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "svg",
    "avif",
    "bmp",
    "ico",
    "heic",
    "tif",
    "tiff",
  ],
  doc: ["doc", "docx", "odt", "rtf", "txt", "md", "pages"],
  sheet: ["xls", "xlsx", "csv", "ods", "numbers"],
  slide: ["ppt", "pptx", "odp", "key"],
  zip: ["zip", "rar", "7z", "tar", "gz"],
  code: [
    "js",
    "ts",
    "json",
    "html",
    "css",
    "py",
    "rs",
    "go",
    "java",
    "c",
    "cpp",
    "sh",
    "xml",
    "yml",
    "yaml",
  ],
  audio: ["mp3", "wav", "ogg", "flac", "m4a"],
  video: ["mp4", "mov", "webm", "mkv", "avi"],
};
const fileKind = (f) =>
  f.dir
    ? "dir"
    : Object.keys(FILE_KINDS).find((k) => FILE_KINDS[k].includes(f.ext)) ||
      "other";

function fileRow(f) {
  const r = el("div", "row file" + (f.missing ? " missing" : ""));
  r.dataset.fileId = f.id;
  r.title = f.missing
    ? "This file was moved or deleted"
    : "Click to open. Drag it into a mail, a web page or a folder to share it.";
  const badge = el("span", "fbadge fb-" + fileKind(f));
  if (f.dir) badge.append(ic("folder-2", 14));
  else badge.textContent = (f.ext || "file").slice(0, 4);
  r.append(badge, el("span", "ttl", f.name));
  const a = el("span", "acts");
  a.append(
    ib("folder-2", "Show in folder", () =>
      send({ cmd: "reveal_file", id: f.id }),
    ),
    ib("close", "Remove from sidebar", () =>
      send({ cmd: "remove_file", id: f.id }),
    ),
  );
  r.append(a);
  r.onclick = (e) => {
    if (noClick) return;
    send({ cmd: "open_file", id: f.id, with_app: e.ctrlKey || e.metaKey });
  };
  r.oncontextmenu = (e) => showFileMenu(e, f);
  armFileDrag(r, f);
  return r;
}

/* Native code runs the drag once the pointer has moved a little with the button held. */
function armFileDrag(row, f) {
  row.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest(".acts")) return;
    const x0 = e.clientX,
      y0 = e.clientY;
    const stop = () => {
      removeEventListener("pointermove", move, true);
      removeEventListener("pointerup", stop, true);
      removeEventListener("pointercancel", stop, true);
    };
    const move = (m) => {
      if (!(m.buttons & 1)) return stop();
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return;
      stop();
      noClick = true;
      setTimeout(() => (noClick = false), 0);
      send({ cmd: "drag_files", ids: [f.id] });
    };
    addEventListener("pointermove", move, true);
    addEventListener("pointerup", stop, true);
    addEventListener("pointercancel", stop, true);
  });
  row.ondragstart = (e) => e.preventDefault();
}

function showFileMenu(e, f) {
  e.preventDefault();
  e.stopPropagation();
  rowMenu.remove();
  folderContextMenu.remove();
  const items = [item("Open", { cmd: "open_file", id: f.id })];
  if (!f.dir)
    items.push(
      item("Open with default app", {
        cmd: "open_file",
        id: f.id,
        with_app: true,
      }),
    );
  items.push(
    item(f.dir ? "Show in file manager" : "Show in folder", {
      cmd: "reveal_file",
      id: f.id,
    }),
  );
  const folders = (S.folders || [])
    .filter((x) => !x.live && x.id !== f.folder_id)
    .slice(0, 8);
  if (folders.length || f.folder_id)
    items.push(el("div", "folder-context-sep"));
  for (const x of folders)
    items.push(
      item("Move to “" + x.name + "”", {
        cmd: "move_file",
        id: f.id,
        folder_id: x.id,
      }),
    );
  if (f.folder_id)
    items.push(
      item("Move out of folder", {
        cmd: "move_file",
        id: f.id,
        folder_id: null,
      }),
    );
  items.push(el("div", "folder-context-sep"));
  const del = item("Remove from sidebar", { cmd: "remove_file", id: f.id });
  del.classList.add("danger");
  items.push(del);
  placeMenu(rowMenu, items, e);
}

/* ---------- files dragged in from outside ----------
   Native code reports where the pointer is (window pixels, already scaled to CSS pixels). */
function fileDropTarget(x, y) {
  const n = document.elementFromPoint(x, y);
  if (!n) return { kind: "open" };
  const group = n.closest(".tab-folder");
  if (group && !group.querySelector(".folder-head[data-live]"))
    return {
      kind: "folder",
      id: group.dataset.folderId,
      node: group.querySelector(".folder-head"),
    };
  const dot = n.closest(".sp");
  if (dot && dot.dataset.id)
    return { kind: "space", id: dot.dataset.id, node: dot };
  if (n.closest("#pinned,#favs")) return { kind: "pinned", node: $("pinned") };
  if (n.closest("#tabs,#pane")) return { kind: "tabs", node: $("pane") };
  return { kind: "open" };
}
let fileHot = null;
window.__fileOver = (pt) => {
  fileHot?.classList.remove("file-hot");
  fileHot = null;
  document.body.classList.toggle("filedrag", !!pt);
  if (!pt) return;
  const t = fileDropTarget(pt[0], pt[1]);
  // Dropping on the lists pins to the pinned area; light that up, not the whole pane.
  fileHot = t.kind === "tabs" || t.kind === "pinned" ? $("pinned") : t.node;
  fileHot?.classList.add("file-hot");
};
window.__fileDropped = (x, y) => {
  window.__fileOver(null);
  const t = fileDropTarget(x, y);
  send({ cmd: "drop_target", kind: t.kind, id: t.id || null });
};

/* A link dragged from a page onto the sidebar opens in a new tab. */
{
  const url = (e) => {
    const t = e.dataTransfer && e.dataTransfer.getData("text/uri-list");
    const first = (t || "").split(/\r?\n/).find((l) => /^https?:\/\//i.test(l));
    return first || null;
  };
  addEventListener("dragover", (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes("text/uri-list"))
      e.preventDefault();
  });
  addEventListener("drop", (e) => {
    const u = url(e);
    if (!u) return;
    e.preventDefault();
    go({ cmd: "new_tab", input: u });
  });
}
