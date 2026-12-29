function renameFolderInline(label, folder) {
  if (label.dataset.editing === "true") return;
  label.dataset.editing = "true";
  const input = el("input", "folder-rename");
  input.value = folder.name;
  label.replaceWith(input);
  input.focus();
  input.select();
  let cancel = false;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      input.blur();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      cancel = true;
      input.blur();
    }
  };
  input.onblur = () => {
    const name = input.value.trim();
    delete label.dataset.editing;
    input.replaceWith(label);
    if (!cancel && name && name !== folder.name)
      send({ cmd: "rename_folder", id: folder.id, name });
  };
}
// Flips the folder's look at once; the native state that follows rebuilds it identically.
function toggleFolderNow(group, head, toggle, glyph, folder) {
  const collapsed = !group.classList.contains("collapsed");
  group.classList.toggle("collapsed", collapsed);
  head.setAttribute("aria-expanded", String(!collapsed));
  if (!folder.live)
    glyph.replaceChildren(ic(collapsed ? "folder-2" : "folder-open", 18));
  send({ cmd: "toggle_folder_collapsed", id: folder.id });
}
function folderGlyph(folder, live) {
  const glyph = el("span", "folder-glyph");
  if (live) {
    glyph.append(
      ic(live.source.kind === "github" ? "git-pull-request" : "rss", 18),
    );
    glyph.title = liveStatus(live);
  } else glyph.append(ic(folder.collapsed ? "folder-2" : "folder-open", 18));
  return glyph;
}

function folderActions(label, folder, live) {
  const actions = el("span", "folder-actions");
  actions.append(
    ...(live
      ? liveActions(folder)
      : [
          ib("pencil", "Rename folder", () =>
            renameFolderInline(label, folder),
          ),
        ]),
    ib("delete-2", "Delete folder", () =>
      send({ cmd: "delete_folder", id: folder.id }),
    ),
  );
  return actions;
}

function folderContents(s, folder, pinned, live) {
  const contents = el("div", "folder-contents");
  // A collapsed folder's rows are never visible, so they are not built at all.
  if (folder.collapsed) return contents;
  if (live) {
    contents.append(...liveRows(live));
    return contents;
  }
  const members = (pinned ? s.pinned : s.tabs).filter(
    (t) => t.folder_id === folder.id,
  );
  const files = (s.files || []).filter((f) => f.folder_id === folder.id);
  contents.append(
    ...members.map((t) => row(t, pinned ? "pin" : "tab")),
    ...files.map(fileRow),
  );
  return contents;
}

function folderNode(s, folder, pinned) {
  const live = folder.live;
  const group = el(
    "div",
    "tab-folder" + (folder.collapsed ? " collapsed" : ""),
  );
  group.dataset.folderId = folder.id;
  const head = el("div", "folder-head");
  head.dataset.folderId = folder.id;
  const toggle = el("span", "folder-chevron");
  toggle.setAttribute("aria-hidden", "true");
  toggle.append(ic(folder.collapsed ? "right" : "down", 13));
  const glyph = folderGlyph(folder, live);
  if (live) head.dataset.live = "1";
  const label = el("span", "folder-name", folder.name);
  label.title = "Double-click to rename";
  label.ondblclick = (e) => {
    e.stopPropagation();
    renameFolderInline(label, folder);
  };
  head.append(toggle, glyph, label, folderActions(label, folder, live));
  head.setAttribute("role", "button");
  head.tabIndex = 0;
  head.setAttribute("aria-expanded", String(!folder.collapsed));
  head.setAttribute(
    "aria-label",
    (folder.collapsed ? "Expand " : "Collapse ") + folder.name,
  );
  head.onclick = (e) => {
    if (e.target.closest(".folder-actions,.folder-rename") || noClick) return;
    toggleFolderNow(group, head, toggle, glyph, folder);
  };
  head.onkeydown = (e) => {
    if (
      (e.key === "Enter" || e.key === " ") &&
      !e.target.closest(".folder-actions,.folder-rename")
    ) {
      e.preventDefault();
      toggleFolderNow(group, head, toggle, glyph, folder);
    }
  };
  head.onpointerdown = (e) => watchFolderDrag(e, head, folder);
  group.append(head, folderContents(s, folder, pinned, live));
  return group;
}

// Tabs that are split together are shown as one row with two halves.
function groupSplits(nodes) {
  const pairs = S.splits || [];
  const byId = new Map(
    nodes
      .filter((n) => n.classList.contains("row"))
      .map((n) => [n.dataset.id, n]),
  );
  const used = new Set();
  const out = [];
  for (const n of nodes) {
    if (used.has(n)) continue;
    const id = n.classList.contains("row") ? n.dataset.id : null;
    const sp = id && pairs.find((p) => p.a === id || p.b === id);
    const a = sp && byId.get(sp.a),
      b = sp && byId.get(sp.b);
    if (a && b && !used.has(a) && !used.has(b)) {
      used.add(a);
      used.add(b);
      const g = el("div", "split-pair");
      g.append(a, b);
      out.push(g);
    } else out.push(n);
  }
  return out;
}

function folderArea(s, pinned) {
  const folders = (s.folders || []).filter((f) => !!f.pinned === pinned);
  const allFolders = s.folders || [];
  const loose = (pinned ? s.pinned : s.tabs).filter(
    (t) => !allFolders.some((f) => f.id === t.folder_id),
  );
  const nodes = loose.map((t) => row(t, pinned ? "pin" : "tab"));
  // Files pinned from the computer sit with the pinned tabs (and inside folders).
  if (pinned)
    nodes.push(...(s.files || []).filter((f) => !f.folder_id).map(fileRow));
  // Folder.order indexes the tabs and folders together, so a folder can sit between any two tabs.
  folders.sort(
    (a, b) =>
      (a.order ?? Number.MAX_SAFE_INTEGER) -
      (b.order ?? Number.MAX_SAFE_INTEGER),
  );
  for (const folder of folders) {
    const at = Math.max(
      0,
      Math.min(
        nodes.length,
        Number.isFinite(folder.order) ? folder.order : nodes.length,
      ),
    );
    nodes.splice(at, 0, folderNode(s, folder, pinned));
  }
  return groupSplits(nodes);
}
