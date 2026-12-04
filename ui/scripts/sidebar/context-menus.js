// Right-clicking open sidebar space offers folder creation without doing it immediately.
const folderContextMenu = el("div", "folder-context-menu");
const createFolderItem = el("button", "folder-context-item", "New folder");
createFolderItem.type = "button";
createFolderItem.onclick = () => {
  folderContextMenu.remove();
  send({ cmd: "create_folder", name: "New folder" });
};
const createLiveFolderItem = el(
  "button",
  "folder-context-item",
  "New live folder",
);
createLiveFolderItem.type = "button";
createLiveFolderItem.onclick = () => {
  folderContextMenu.remove();
  openView("livefolder:add");
};
const editSpaceItem = el("button", "folder-context-item", "Edit space");
editSpaceItem.type = "button";
editSpaceItem.onclick = () => {
  folderContextMenu.remove();
  openView("space:edit");
};
folderContextMenu.append(createFolderItem, createLiveFolderItem, editSpaceItem);

// Right-clicking a tab row: split view actions.
const rowMenu = el("div", "folder-context-menu");
function showRowMenu(e, t) {
  e.preventDefault();
  e.stopPropagation();
  folderContextMenu.remove();
  rowMenu.remove();
  // `cmd` is either a message for the browser or a function to run in place.
  const item = (label, cmd) => {
    const b = el("button", "folder-context-item", label);
    b.type = "button";
    b.onclick = () => {
      rowMenu.remove();
      if (typeof cmd === "function") cmd();
      else send(cmd);
    };
    return b;
  };
  const pair = (S.splits || []).find((p) => p.a === t.id || p.b === t.id);
  const live = S.split && (S.split.a === t.id || S.split.b === t.id);
  const items = [];
  if (pair) {
    items.push(item("Close split view", { cmd: "split_close", id: t.id }));
    if (live)
      items.push(
        item(S.split.stacked ? "Side by side" : "Top and bottom", {
          cmd: "split_orientation",
        }),
      );
  } else if (S.active && S.active !== t.id) {
    items.push(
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
    );
  }
  const tail = [];
  const favorite = S.favorites.some((f) => f.id === t.id);
  // A favorite is a bare tile with no name on it, so there is nothing to edit in place.
  if (!favorite) tail.push(item("Rename tab", () => renameTabInline(t.id)));
  const inTabs = S.tabs.some((x) => x.id === t.id),
    inPinned = S.pinned.some((x) => x.id === t.id);
  if (inTabs)
    items.push(
      item("Pin tab", { cmd: "move_tab", id: t.id, to: "pinned", index: 9999 }),
    );
  if (inPinned)
    items.push(
      item("Unpin tab", { cmd: "move_tab", id: t.id, to: "tab", index: 0 }),
    );
  if (t.folder_id)
    items.push(
      item("Remove from folder", {
        cmd: "move_tab_to_folder",
        id: t.id,
        folder_id: null,
      }),
    );
  if (t.url && /^https?:/i.test(t.url))
    tail.push(
      Object.assign(item("Copy link", { cmd: "noop" }), {
        onclick: () => {
          rowMenu.remove();
          window.__copyLink(t.url, "Link copied");
        },
      }),
    );
  if (t.kind !== "favorite" && !S.favorites.some((f) => f.id === t.id))
    tail.push(item("Add to favorites", { cmd: "fav_tab", id: t.id }));
  if (t.url && /^https?:/i.test(t.url))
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
  const close = item("Close tab", { cmd: "noop" });
  close.onclick = () => {
    rowMenu.remove();
    window.__closeTab(t.id);
  };
  close.classList.add("danger");
  tail.push(close);
  if (items.length) items.push(el("div", "folder-context-sep"));
  items.push(...tail);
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
  const editSpace = el("button", "folder-context-item", "Edit space");
  editSpace.type = "button";
  editSpace.onclick = () => {
    rowMenu.remove();
    openView("space:edit");
  };
  placeMenu(rowMenu, [editSpace], e);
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
