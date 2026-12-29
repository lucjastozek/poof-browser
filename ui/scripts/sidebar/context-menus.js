// A menu button. Running it closes the menu first.
function menuButton(menu, label, fn, danger = false) {
  const b = el(
    "button",
    "folder-context-item" + (danger ? " danger" : ""),
    label,
  );
  b.type = "button";
  b.onclick = () => {
    menu.remove();
    fn();
  };
  return b;
}

// Right-clicking open sidebar space offers folder creation without doing it immediately.
const folderContextMenu = el("div", "folder-context-menu");
const createFolderItem = menuButton(folderContextMenu, "New folder", () =>
  send({ cmd: "create_folder", name: "New folder" }),
);
const createLiveFolderItem = menuButton(
  folderContextMenu,
  "New live folder",
  () => openView("livefolder:add"),
);
const editSpaceItem = menuButton(folderContextMenu, "Edit space", () =>
  openView("space:edit"),
);
folderContextMenu.append(createFolderItem, createLiveFolderItem, editSpaceItem);

// Right-clicking a tab row: split view, pinning and the tab's own actions.
const rowMenu = el("div", "folder-context-menu");
function splitMenuItems(t, item) {
  const pair = (S.splits || []).find((p) => p.a === t.id || p.b === t.id);
  if (pair) {
    const live = S.split && (S.split.a === t.id || S.split.b === t.id);
    const items = [item("Close split view", { cmd: "split_close", id: t.id })];
    if (live)
      items.push(
        item(S.split.stacked ? "Side by side" : "Top and bottom", {
          cmd: "split_orientation",
        }),
      );
    return items;
  }
  if (S.active && S.active !== t.id)
    return [
      item("Split side by side", {
        cmd: "split_tab",
        id: t.id,
        stacked: false,
      }),
      item("Split top and bottom", {
        cmd: "split_tab",
        id: t.id,
        stacked: true,
      }),
    ];
  return [];
}
function rowTailItems(t, item) {
  const web = !!t.url && /^https?:/i.test(t.url);
  const tail = [];
  // A favorite is a bare tile with no name on it, so there is nothing to edit in place.
  if (!S.favorites.some((f) => f.id === t.id))
    tail.push(item("Rename tab", () => renameTabInline(t.id)));
  if (web)
    tail.push(item("Copy link", () => window.__copyLink(t.url, "Link copied")));
  if (!S.favorites.some((f) => f.id === t.id))
    tail.push(item("Add to favorites", { cmd: "fav_tab", id: t.id }));
  if (web)
    tail.push(
      item("Clear site data and reload", { cmd: "clear_site_data", id: t.id }),
    );
  tail.push(
    item(t.awake ? "Allow sleep" : "Keep awake", {
      cmd: "set_keep_awake",
      id: t.id,
      on: !t.awake,
    }),
  );
  if (t.loaded)
    tail.push(item("Put to sleep", { cmd: "unload_tab", id: t.id }));
  const close = item("Close tab", () => window.__closeTab(t.id));
  close.classList.add("danger");
  tail.push(close);
  return tail;
}
/** A row-menu button; `cmd` is a message for the browser, or a function to run in place. */
function rowMenuItem(label, cmd) {
  return menuButton(
    rowMenu,
    label,
    typeof cmd === "function" ? cmd : () => send(cmd),
  );
}
function showRowMenu(e, t) {
  e.preventDefault();
  e.stopPropagation();
  folderContextMenu.remove();
  rowMenu.remove();
  const items = splitMenuItems(t, rowMenuItem);
  if (S.tabs.some((x) => x.id === t.id))
    items.push(
      rowMenuItem("Pin tab", {
        cmd: "move_tab",
        id: t.id,
        to: "pinned",
        index: 9999,
      }),
    );
  if (S.pinned.some((x) => x.id === t.id))
    items.push(
      rowMenuItem("Unpin tab", {
        cmd: "move_tab",
        id: t.id,
        to: "tab",
        index: 0,
      }),
    );
  if (t.folder_id)
    items.push(
      rowMenuItem("Remove from folder", {
        cmd: "move_tab_to_folder",
        id: t.id,
        folder_id: null,
      }),
    );
  if (items.length) items.push(el("div", "folder-context-sep"));
  items.push(...rowTailItems(t, rowMenuItem));
  placeMenu(rowMenu, items, e);
}
// Measures the menu after it is in the DOM so it never spills past the sidebar or window.
function placeMenu(menu, items, e) {
  menu.setAttribute("role", "menu");
  items.forEach(
    (i) => i.matches?.("button") && i.setAttribute("role", "menuitem"),
  );
  menu.replaceChildren(...items);
  menu.style.visibility = "hidden";
  $("side").append(menu);
  const b = $("side").getBoundingClientRect();
  const w = menu.offsetWidth,
    h = menu.offsetHeight;
  const x = Math.max(6, Math.min(e.clientX - b.left, b.width - w - 6));
  let y = e.clientY - b.top;
  if (y + h > b.height - 6) y = Math.max(6, y - h);
  menu.style.left = x + "px";
  menu.style.top = y + "px";
  menu.style.visibility = "";
  const first = menu.querySelector("button");
  const from = document.activeElement;
  menu.__from = from && $("side").contains(from) ? from : null; // focus goes back here on close
  if (first) first.focus({ preventScroll: true });
}
function menuKeys(menu, e) {
  if (!menu.isConnected) return;
  if (e.key === "Tab") {
    e.preventDefault();
    menu.remove();
    return;
  }
  const btns = [...menu.querySelectorAll("button")];
  const i = btns.indexOf(document.activeElement);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const d = e.key === "ArrowDown" ? 1 : -1;
    btns[(i + d + btns.length) % btns.length]?.focus();
  }
}

$("side").addEventListener("contextmenu", (e) => {
  if (
    e.target.closest(
      ".row,.tile,.tab-folder,.folder-actions,.folder-rename,input,button,a",
    )
  )
    return;
  e.preventDefault();
  rowMenu.remove();
  folderContextMenu.remove();
  placeMenu(
    folderContextMenu,
    [createFolderItem, createLiveFolderItem, editSpaceItem],
    e,
  );
});
$("hdr").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  e.stopPropagation();
  rowMenu.remove();
  folderContextMenu.remove();
  placeMenu(
    rowMenu,
    [menuButton(rowMenu, "Edit space", () => openView("space:edit"))],
    e,
  );
});
document.addEventListener("keydown", (e) => {
  menuKeys(rowMenu, e);
  menuKeys(folderContextMenu, e);
});
window.addEventListener("blur", () => {
  rowMenu.remove();
  folderContextMenu.remove();
});
document.addEventListener("pointerdown", (e) => {
  if (!folderContextMenu.contains(e.target)) folderContextMenu.remove();
  if (!rowMenu.contains(e.target)) rowMenu.remove();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    folderContextMenu.remove();
    rowMenu.remove();
  }
});
