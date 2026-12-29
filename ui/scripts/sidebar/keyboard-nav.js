/* The tab list is one tab stop (a roving tabindex). This file finds its items and gives them ARIA roles
   and names, so Voice Control and screen readers can name icon-only buttons too. */
const NAV_ITEM =
  "#favs .tile, #pinned .row, #pinned .folder-head, #pinned .live-item, #tabs .row, #tabs .folder-head, #tabs .live-item";
const side = $("side");

side.setAttribute("role", "navigation");
side.setAttribute("aria-label", "Tabs and spaces");
$("pageToolbar").setAttribute("role", "toolbar");
$("pageToolbar").setAttribute("aria-label", "Page controls");
$("sidebarToolbar").setAttribute("role", "toolbar");
$("sidebarToolbar").setAttribute("aria-label", "Sidebar controls");
$("url").setAttribute("aria-label", "Address and search bar");
[
  ["favs", "Favorites"],
  ["pinned", "Pinned tabs"],
  ["tabs", "Tabs"],
].forEach(([id, label]) => {
  const n = $(id);
  n.setAttribute("role", "tree");
  n.setAttribute("aria-label", label);
  n.setAttribute("aria-orientation", "vertical");
});

const notInSwipe = (n) => !n.closest("#swipe");
const navItems = () =>
  [...document.querySelectorAll(NAV_ITEM)].filter(
    (n) =>
      notInSwipe(n) &&
      (n.classList.contains("folder-head") ||
        !n.closest(".tab-folder.collapsed")),
  );
const navKeyOf = (n) =>
  n.dataset.fileId
    ? "x:" + n.dataset.fileId
    : n.dataset.id
      ? "t:" + n.dataset.id
      : n.dataset.folderId
        ? "f:" + n.dataset.folderId
        : "l:" + (n.querySelector(".ttl")?.textContent || "");
const navItemOf = (n) => (n && n.closest ? n.closest(NAV_ITEM) : null);
const findTab = (id) =>
  [...S.favorites, ...S.pinned, ...S.tabs].find((t) => t.id === id);
const folderOf = (head) =>
  (S.folders || []).find((f) => f.id === head.dataset.folderId);
const navNameOf = (n) =>
  n.getAttribute("aria-label") || n.textContent.trim() || "item";
window.__navKeyOf = (n) => {
  const it = navItemOf(n);
  return it ? navKeyOf(it) : null;
};
window.__focusNavKey = (key) => {
  const it = navItems().find((n) => navKeyOf(n) === key);
  if (!it) return false;
  it.focus({ preventScroll: true });
  return true;
};

let roving = null; // key of the item that holds tabindex 0
function setRoving(it) {
  roving = navKeyOf(it);
  navItems().forEach((n) => (n.tabIndex = n === it ? 0 : -1));
}

function labelFile(n) {
  const f = (S.files || []).find((x) => x.id === n.dataset.fileId) || {};
  n.setAttribute(
    "aria-label",
    (f.name || "File") +
      (f.dir ? ", folder" : ", file") +
      (f.missing ? ", missing" : ""),
  );
  n.setAttribute("aria-level", n.closest(".folder-contents") ? "2" : "1");
}

function labelTab(n) {
  const t = findTab(n.dataset.id) || {};
  const fav = n.classList.contains("tile");
  n.setAttribute(
    "aria-label",
    tabName(t) +
      (fav ? ", favorite" : "") +
      (t.loaded === false ? ", asleep" : "") +
      (t.awake ? ", kept awake" : ""),
  );
  n.setAttribute("aria-selected", String(S.active === n.dataset.id));
  n.setAttribute("aria-level", n.closest(".folder-contents") ? "2" : "1");
}

function labelItem(n) {
  if (n.dataset.fileId) labelFile(n);
  else if (n.dataset.id) labelTab(n);
  else if (n.classList.contains("folder-head")) {
    const name = n.querySelector(".folder-name,.folder-rename");
    n.setAttribute(
      "aria-label",
      (name && (name.value || name.textContent)) || "Folder",
    );
    n.setAttribute("aria-level", "1");
  } else n.setAttribute("aria-level", "2");
}

function decorate() {
  if (!S) return;
  const items = navItems();
  for (const n of items) {
    n.setAttribute("role", "treeitem");
    n.tabIndex = -1;
    n.querySelectorAll(".acts button, .folder-actions button").forEach(
      (b) => (b.tabIndex = -1),
    );
    labelItem(n);
  }
  document
    .querySelectorAll(".folder-contents")
    .forEach((c) => c.setAttribute("role", "group"));
  document
    .querySelectorAll(".tab-folder, .split-pair")
    .forEach((c) => c.setAttribute("role", "none"));
  const keep =
    items.find((n) => navKeyOf(n) === roving) ||
    items.find((n) => n.classList.contains("on")) ||
    items[0];
  if (keep) setRoving(keep);
}

side.addEventListener("focusin", (e) => {
  const it = navItemOf(e.target);
  if (it && it === e.target && notInSwipe(it)) setRoving(it);
});
