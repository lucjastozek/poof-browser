/* ---------- extensions manager (an overlay over the page, like the command palette) ----------
   See what is installed, pin it to the toolbar, turn it on or off (applied at the next start, as removing
   is), read what it asks for, open its options or Web Store page, or remove it. Nothing is removed without
   a second click. Extensions are added from the Chrome Web Store, through its own "Add to poof" button. */

/* What a permission lets an extension do, in plain words. Unknown ones are shown as written. */
const EXT_PERMISSIONS = {
  "<all_urls>": "Read and change every website you visit",
  activeTab: "Read the page you are on, when you use the extension",
  alarms: "Run tasks in the background on a schedule",
  bookmarks: "Read and change your bookmarks",
  contextMenus: "Add items to the right-click menu",
  cookies: "Read and change cookies",
  downloads: "Start and manage downloads",
  history: "Read your browsing history",
  nativeMessaging: "Exchange messages with programs on your computer",
  notifications: "Show notifications",
  scripting: "Run scripts on pages",
  storage: "Save data for the extension",
  tabs: "See the addresses and titles of your tabs",
  webNavigation: "Follow page loads in your tabs",
  webRequest: "Watch and change the requests pages make",
};

const STORE_ID = /^[a-p]{32}$/;
let extList = null; // the list element of the open manager
let extCountEl = null;
let extNoticeEl = null;
let extRestartPending = false; // a switch was turned: the change applies at the next start
const extOpen = new Set(); // the folders of the cards that are open, kept across list refreshes

function buildExt(v) {
  const wrap = el("div", "ext-wrap");
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target === wrap) closeView();
  });
  const panel = el("div", "ext-panel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Extensions");
  extNoticeEl = el("div", "ext-notice");
  extNoticeEl.hidden = true;
  extList = el("div", "ext-list");
  panel.append(extHead(), extNoticeEl, extList, extFootNote());
  wrap.append(panel);
  v.replaceChildren(wrap);
  paintExtView();
  send({ cmd: "list_ext" });
}

function extHead() {
  const head = el("header", "ext-head-row");
  const titles = el("div", "ext-titles");
  titles.append(el("h2", "ext-title", "Extensions"));
  extCountEl = el("span", "ext-count");
  titles.append(extCountEl);
  head.append(
    titles,
    ib("close", "Close", () => closeView()),
  );
  return head;
}

/* The bottom of the manager: the way to find more extensions, and what this engine does not do yet. */
function extFootNote() {
  const foot = el("div", "ext-foot-note");
  const store = btn(
    "sm ghost ext-store",
    "Find more in the Chrome Web Store",
    () => go({ cmd: "new_tab", input: "https://chromewebstore.google.com/" }),
  );
  store.prepend(ic("external-link", 14));
  foot.append(
    el(
      "p",
      "ext-note-text",
      "Extensions run in the background and on pages, like ad blockers. Popups open in a tab, and options pages open in a tab too. Installing happens on each extension’s Web Store page.",
    ),
    store,
  );
  return foot;
}

/* The list, the count, and the restart line. Redrawn whenever the browser sends the list. */
function paintExtView() {
  if (!extList || !extList.isConnected) return;
  const pinned = EXTS.filter((x) => x.pinned).length;
  extCountEl.textContent = EXTS.length
    ? EXTS.length + " installed" + (pinned ? " · " + pinned + " pinned" : "")
    : "";
  paintExtNotice();
  if (!EXTS.length) {
    extList.replaceChildren(extEmpty());
  } else {
    extList.replaceChildren(...EXTS.map(extCard));
  }
  if (extFocus) {
    const dir = extFocus;
    extFocus = null;
    focusExtCard(dir);
  }
}

/* The restart line. Its own function, so a switch can show it without redrawing the list under the user. */
function paintExtNotice() {
  extNoticeEl.hidden = !extRestartPending;
  extNoticeEl.replaceChildren();
  if (!extRestartPending) return;
  const text = el(
    "span",
    null,
    "Turning extensions on or off applies after you restart poof.",
  );
  const ok = btn("sm ghost", "Got it", () => {
    extRestartPending = false;
    paintExtNotice();
  });
  extNoticeEl.append(text, ok);
}

function focusExtCard(dir) {
  const card =
    extList && extList.querySelector('[data-dir="' + CSS.escape(dir) + '"]');
  if (!card) return;
  const head = card.querySelector(".ext-head");
  if (head.getAttribute("aria-expanded") !== "true") head.click();
  card.scrollIntoView({ block: "nearest" });
  head.focus({ preventScroll: true });
}

function extEmpty() {
  const e = el("div", "ext-empty");
  e.append(
    ic("plugin-2", 28),
    el("b", null, "No extensions yet"),
    el(
      "p",
      null,
      "Add one from the Chrome Web Store, or paste its link above.",
    ),
  );
  const browse = btn("ghost", "Browse the Chrome Web Store", () =>
    go({ cmd: "new_tab", input: "https://chromewebstore.google.com/" }),
  );
  browse.prepend(ic("external-link", 14));
  e.append(browse);
  return e;
}

/* One extension: a row that opens to show its details and settings. */
function extCard(x) {
  const card = el("article", "ext-card" + (x.enabled ? "" : " off"));
  card.dataset.dir = x.dir;
  const head = el("button", "ext-head");
  head.type = "button";
  const isOpen = extOpen.has(x.dir);
  head.setAttribute("aria-expanded", String(isOpen));
  const meta = el("span", "ext-meta");
  const status = [
    x.version ? "Version " + x.version : "",
    x.enabled ? "On" : "Off",
    x.pinned ? "Pinned" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  meta.append(el("span", "ext-name", x.name), el("span", "ext-sub", status));
  head.append(extIcon(x), meta, ic("arrow-right", 14));
  const chevron = head.lastChild;
  chevron.classList.add("ext-chevron");
  const body = el("div", "ext-body");
  body.hidden = !isOpen;
  card.classList.toggle("open", isOpen);
  head.addEventListener("click", () => {
    const open = body.hidden;
    body.hidden = !open;
    head.setAttribute("aria-expanded", String(open));
    card.classList.toggle("open", open);
    if (open) extOpen.add(x.dir);
    else extOpen.delete(x.dir);
  });
  body.append(
    el("p", "ext-desc", x.description || "No description."),
    extPinRow(x),
    extOnRow(x),
    extPermissions(x),
    extFoot(x),
  );
  card.append(head, body);
  return card;
}

function extPinRow(x) {
  return switchRow(
    "Show in toolbar",
    x.pinned
      ? "Its icon sits next to the puzzle button"
      : "Put its icon next to the puzzle button",
    x.pinned,
    (on) => send({ cmd: "pin_ext", dir: x.dir, on }),
  );
}

function extOnRow(x) {
  return switchRow(
    "Turned on",
    x.enabled
      ? "Runs on every page"
      : "Off: it does not run until you turn it back on",
    x.enabled,
    (on) => {
      send({ cmd: "set_ext_enabled", dir: x.dir, on });
      extRestartPending = true;
      paintExtNotice();
    },
  );
}

function extPermissions(x) {
  const wrap = el("div", "ext-perms");
  wrap.append(
    el(
      "b",
      null,
      x.permissions.length ? "It can" : "It asks for nothing special",
    ),
  );
  if (x.permissions.length) {
    const list = el("ul", "ext-perm-list");
    x.permissions.forEach((p) => {
      const li = el("li");
      li.textContent =
        EXT_PERMISSIONS[p] || (p.includes("://") ? "Access to " + p : p);
      list.append(li);
    });
    wrap.append(list);
  }
  return wrap;
}

/* The footer: the Web Store page (for store installs), and removing it, with a confirmation. */
function extFoot(x) {
  const foot = el("div", "ext-foot");
  const show = () => {
    foot.replaceChildren();
    if (STORE_ID.test(x.dir)) {
      const store = btn("sm ghost", "Web Store page", () =>
        go({
          cmd: "new_tab",
          input: "https://chromewebstore.google.com/detail/" + x.dir,
        }),
      );
      store.prepend(ic("external-link", 14));
      foot.append(store);
    }
    const spacer = el("span", "grow");
    const remove = btn("sm ghost danger", "Remove", () => confirmRemove());
    foot.append(spacer, remove);
  };
  const confirmRemove = () => {
    foot.replaceChildren();
    const ask = el(
      "span",
      "ext-confirm",
      "Remove " + x.name + "? Its data is deleted.",
    );
    const cancel = btn("sm ghost", "Cancel", show);
    const yes = btn("sm danger", "Remove", () =>
      send({ cmd: "remove_ext", dir: x.dir }),
    );
    foot.append(ask, cancel, yes);
    yes.focus();
  };
  show();
  return foot;
}
