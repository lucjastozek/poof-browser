/* ---------- settings: a full-area view, a rail of tabs and one panel at a time ----------
   The rail is a column on a wide window and a row on a narrow one (settings.css). A tab is
   [id, icon, label, subtitle]; each panel is built by the function named in `buildSettings`. */
const SETTINGS_TABS = [
  [
    "general",
    "settings-3",
    "General",
    "Browsing, updates and your default browser",
  ],
  ["appearance", "sun", "Appearance", "Theme, size and how pages read"],
  ["privacy", "lock", "Privacy & data", "What poof keeps, and for how long"],
  [
    "links",
    "airplane",
    "Air Traffic Control",
    "Choose the space each link opens in",
  ],
  [
    "boosts",
    "magic-2",
    "Boosts",
    "Styles and scripts for the sites you choose",
  ],
  ["import", "download-2", "Import & backup", "Bring things in, or save them"],
  ["shortcuts", "key-2", "Shortcuts", "Keys for everything poof does"],
  ["developer", "code", "Developer", "Tools for people who build for the web"],
];
let settingsTab = "general";

function tabIndex(tab) {
  return SETTINGS_TABS.findIndex((t) => t[0] === tab);
}

/* Rows that `field()` put straight into a section go into one rounded card, so the sections of
   every panel (also the ones built in other files) share a look. */
function groupSections(body) {
  body.querySelectorAll(":scope > .fl:not(.bare)").forEach((fl, n) => {
    const label = fl.querySelector(":scope > .label");
    const group = el("div", "sgroup");
    group.append(...[...fl.children].filter((c) => c !== label));
    if (label) {
      label.id = "sec-" + n;
      group.setAttribute("role", "group");
      group.setAttribute("aria-labelledby", label.id);
    }
    fl.append(group);
  });
}

/* The bar above a panel. The tab is already named in the rail, so only the close button is shown. */
function settingsHeader() {
  const head = el("header");
  head.append(ib("close", "Close settings", closeView));
  return head;
}

/* One tab button: a colour tile with the icon, then the label (hidden on a very narrow window). */
function settingsTabButton(id, icon, label) {
  const b = el("button", "settings-tab");
  b.type = "button";
  b.id = "settings-tab-" + id;
  b.dataset.tab = id;
  b.setAttribute("role", "tab");
  b.setAttribute("aria-controls", "settings-panel");
  const tile = el("span", "tab-tile");
  tile.setAttribute("aria-hidden", "true");
  tile.append(ic(icon, 15));
  b.append(tile, el("span", "tab-label", label));
  b.title = label; // the label is hidden when the dialog is very narrow
  return b;
}

function buildSettings(v) {
  const wrap = el("div", "settings-scrim");
  const modal = el("div", "settings-modal");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "Settings");
  const nav = el("nav", "settings-nav");
  nav.setAttribute("aria-label", "Settings sections");
  const tabs = el("div", "settings-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-orientation", "vertical");
  // The pill that slides to the open tab; it is only decoration, so screen readers skip it.
  const indicator = el("span", "settings-indicator");
  indicator.setAttribute("aria-hidden", "true");
  tabs.append(indicator);
  nav.append(el("div", "settings-nav-title", "Settings"), tabs);
  const content = el("div", "settings-content");
  const panels = {
    general: generalPanel,
    appearance: appearancePanel,
    privacy: privacyPanel,
    links: linkRoutingPanel,
    boosts: boostsPanel,
    import: importPanel,
    developer: developerPanel,
  };
  let shortcutsHost = null;

  const tabButtons = () => [...tabs.querySelectorAll(".settings-tab")];
  const tabButton = (id) => tabButtons().find((b) => b.dataset.tab === id);

  /* Moves the pill onto the open tab. Measured, so it follows the layout (rail or row). */
  function moveIndicator() {
    const on = tabs.querySelector(".settings-tab.on");
    if (!on) return;
    indicator.style.width = on.offsetWidth + "px";
    indicator.style.height = on.offsetHeight + "px";
    indicator.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  }

  /* Draw a tab. `keep` re-draws the open one in place (same scroll, same focused control).
     `dir` (1 or -1) says which way a swipe or arrow key moved, so the panel slides that way. */
  function show(tab, keep, dir) {
    if (window.__stopShortcutCapture) window.__stopShortcutCapture();
    const old = content.querySelector(".settings-panel");
    const scroll = keep && old ? old.scrollTop : 0;
    const active = document.activeElement;
    const focusKey =
      keep && old && old.contains(active)
        ? active.getAttribute("aria-label") || active.textContent
        : null;
    settingsTab = tab;
    shortcutsHost = null;
    tabButtons().forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    moveIndicator();
    const head = settingsHeader();
    const body = el("div", "settings-panel");
    body.id = "settings-panel";
    body.setAttribute("role", "tabpanel");
    body.setAttribute("aria-labelledby", "settings-tab-" + tab);
    if (dir && !keep) body.classList.add(dir > 0 ? "slide-next" : "slide-prev");
    if (tab === "shortcuts") {
      shortcutsHost = shortcutsPanel();
      body.append(shortcutsHost);
    } else {
      body.append(...panels[tab]());
      groupSections(body);
    }
    content.replaceChildren(head, body);
    if (scroll) body.scrollTop = scroll;
    if (focusKey) {
      const again = [
        ...body.querySelectorAll("button, input, select, textarea"),
      ].find(
        (c) => (c.getAttribute("aria-label") || c.textContent) === focusKey,
      );
      if (again) again.focus({ preventScroll: true });
    }
  }

  /* One tab to the left (-1) or right (1): a swipe, or the same keys the tab list uses. Stops at
     the ends rather than wrapping, so a long swipe never lands somewhere unexpected. */
  function stepTab(dir) {
    const to = tabIndex(settingsTab) + dir;
    if (to < 0 || to >= SETTINGS_TABS.length) return;
    const focusInTabs = tabs.contains(document.activeElement);
    show(SETTINGS_TABS[to][0], false, dir);
    if (focusInTabs)
      tabButton(SETTINGS_TABS[to][0]).focus({ preventScroll: true });
  }

  window.__reshowSettings = () => show(settingsTab, true);

  SETTINGS_TABS.forEach(([id, icon, label], index) => {
    const b = settingsTabButton(id, icon, label);
    b.onclick = () => show(id, false, index - tabIndex(settingsTab));
    b.onkeydown = (e) => {
      const last = SETTINGS_TABS.length - 1;
      const next = {
        ArrowDown: index + 1,
        ArrowRight: index + 1,
        ArrowUp: index - 1,
        ArrowLeft: index - 1,
        Home: 0,
        End: last,
      }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      const to = (next + last + 1) % (last + 1);
      show(SETTINGS_TABS[to][0], false, to > index ? 1 : -1);
      tabButton(SETTINGS_TABS[to][0]).focus();
      tabButton(SETTINGS_TABS[to][0]).scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    };
    tabs.append(b);
  });
  attachSettingsSwipe(content, stepTab);
  modal.append(nav, content);
  wrap.append(modal);
  // A floating panel over the page: a press outside it closes it, as before.
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target === wrap) closeView();
  });
  v.replaceChildren(wrap);
  show(settingsTab);
  // Keyboard users land on the open tab; a mouse user sees no focus ring from this.
  const current = tabs.querySelector(".on");
  if (current) {
    current.focus({ preventScroll: true });
    current.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  // The pill follows the layout: a window that gets narrower turns the rail into a row.
  const resizing = new ResizeObserver(() => {
    if (!tabs.isConnected) return resizing.disconnect();
    moveIndicator();
  });
  resizing.observe(tabs);

  // The shortcut list follows state pushes (a moved chord changes two rows).
  const base = window.__setState;
  if (!base._settingsWrapped) {
    const wrapped = (s) => {
      base(s);
      if (ov !== "settings") return;
      if (window.__repaintShortcuts) window.__repaintShortcuts();
      if (window.__repaintLinkRules) window.__repaintLinkRules();
      if (window.__repaintBoosts) window.__repaintBoosts();
    };
    wrapped._settingsWrapped = true;
    window.__setState = wrapped;
  }
  window.__repaintShortcuts = () => shortcutsHost && shortcutsHost._repaint();
}
