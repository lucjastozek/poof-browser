/* The folder context menu, and the menus that Shift+F10 and the Menu key open for the focused row. */
const folderMenu = el("div", "folder-context-menu");

function showFolderMenu(e, folder, head) {
  e.preventDefault();
  e.stopPropagation();
  rowMenu.remove();
  folderContextMenu.remove();
  folderMenu.remove();
  const items = [];
  const name = head.querySelector(".folder-name");
  if (!folder.live && name)
    items.push(
      menuButton(folderMenu, "Rename", () => renameFolderInline(name, folder)),
    );
  items.push(
    menuButton(folderMenu, folder.collapsed ? "Expand" : "Collapse", () =>
      send({ cmd: "toggle_folder_collapsed", id: folder.id }),
    ),
    el("div", "folder-context-sep"),
    menuButton(
      folderMenu,
      "Delete folder",
      () => send({ cmd: "delete_folder", id: folder.id }),
      true,
    ),
  );
  placeMenu(folderMenu, items, e);
}

function openMenuFor(it, at) {
  const r = it.getBoundingClientRect();
  const e = {
    preventDefault() {},
    stopPropagation() {},
    clientX: at ? at.x : r.left + 28,
    clientY: at ? at.y : r.bottom - 4,
  };
  if (it.classList.contains("folder-head")) {
    const f = folderOf(it);
    if (f) showFolderMenu(e, f, it);
  } else if (it.dataset.fileId) {
    const f = (S.files || []).find((x) => x.id === it.dataset.fileId);
    if (f) showFileMenu(e, f);
  } else if (it.dataset.id) {
    const t = findTab(it.dataset.id);
    if (t) showRowMenu(e, t);
  }
}

side.addEventListener("contextmenu", (e) => {
  const head = e.target.closest && e.target.closest(".folder-head");
  if (head && notInSwipe(head) && !e.target.closest(".folder-rename")) {
    const f = folderOf(head);
    if (f) showFolderMenu(e, f, head);
  }
});
document.addEventListener("pointerdown", (e) => {
  if (!folderMenu.contains(e.target)) folderMenu.remove();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") folderMenu.remove();
  menuKeys(folderMenu, e);
});
