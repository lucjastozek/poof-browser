/* ---------- settings: a tabbed panel over a picture of the page ---------- */
const SETTINGS_TABS = [
  ["general", "settings-3", "General"],
  ["appearance", "sun", "Appearance"],
  ["privacy", "lock", "Privacy & data"],
  ["links", "airplane", "Air Traffic Control"],
  ["boosts", "magic-2", "Boosts"],
  ["import", "download-2", "Import & backup"],
  ["shortcuts", "key-2", "Shortcuts"],
  ["developer", "code", "Developer"],
];
let settingsTab = "general";

/* A labelled on/off row. `change(on)` runs after the switch flips. */
function switchRow(label, hint, on, change) {
  const sw = el("button", "switch");
  sw.type = "button";
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", String(!!on));
  const text = el("span", "t");
  text.append(el("span", null, label), el("small", null, hint));
  sw.append(text, el("span", "track"));
  sw.onclick = () => {
    const next = sw.getAttribute("aria-checked") !== "true";
    sw.setAttribute("aria-checked", String(next));
    change(next);
  };
  return sw;
}

/* A segmented control; `pick(value)` runs on click. */
function segmented(options, current, pick, label) {
  const seg = el("div", "seg");
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", label);
  options.forEach(([value, text, icon]) => {
    const b = el("button", value === current ? "on" : "");
    b.type = "button";
    b.setAttribute("aria-pressed", String(value === current));
    if (icon) b.append(ic(icon, 15));
    b.append(el("span", null, text));
    b.onclick = () => {
      pick(value);
      [...seg.children].forEach((c, i) => {
        const on = options[i][0] === value;
        c.classList.toggle("on", on);
        c.setAttribute("aria-pressed", String(on));
      });
    };
    seg.append(b);
  });
  return seg;
}

/* One setting: name and hint on the left, its control on the right. A `stacked` row puts a wide
   control (text areas, button groups) under the text instead. */
function settingRow(label, hint, control, stacked) {
  const r = el("div", "srow" + (stacked ? " stacked" : ""));
  const text = el("div", "srow-t");
  text.append(el("span", "srow-name", label));
  if (hint) text.append(el("small", null, hint));
  const slot = el("div", "srow-c");
  slot.append(control);
  r.append(text, slot);
  return r;
}

/* A row of buttons (and a status line) under a section's rows. */
function actions(...items) {
  const box = el("div", "srow-actions");
  box.append(...items);
  return box;
}

const RETENTION_CHOICES = [
  ["24", "1d", "24 hours"],
  ["48", "2d", "48 hours"],
  ["72", "3d", "72 hours"],
  ["168", "1w", "1 week"],
  ["336", "2w", "2 weeks"],
];

/* The pill group for one retention period; `change(value)` gets the hours as a string. */
function retentionPills(label, current, allowOff, change) {
  const options = allowOff
    ? [["0", "Off", "Off"], ...RETENTION_CHOICES]
    : RETENTION_CHOICES;
  const group = el("div", "retention-options");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  options.forEach(([value, short, full]) => {
    const b = el("button", "retention-pill", short);
    b.type = "button";
    b.title = full;
    b.setAttribute("aria-label", label + ": " + full);
    b.classList.toggle("selected", value === current);
    b.setAttribute("aria-pressed", String(value === current));
    b.onclick = () => {
      [...group.children].forEach((c) => {
        const on = c === b;
        c.classList.toggle("selected", on);
        c.setAttribute("aria-pressed", String(on));
      });
      change(value);
    };
    group.append(b);
  });
  return group;
}

function developerPanel() {
  const dock = segmented(
    [
      ["right", "Right"],
      ["left", "Left"],
      ["bottom", "Bottom"],
      ["top", "Top"],
    ],
    S.devtools_position,
    (value) => {
      S.devtools_position = value;
      send({ cmd: "devtools_position", position: value });
    },
    "Developer tools dock",
  );
  const size = segmented(
    [
      ["320", "Narrow"],
      ["420", "Default"],
      ["560", "Wide"],
    ],
    String(Number(S.devtools_size || 420)),
    (value) => {
      S.devtools_size = Number(value);
      send({ cmd: "devtools_size", size: Number(value), persist: true });
    },
    "Developer tools size",
  );
  return [
    field(
      "Developer tools",
      settingRow(
        "Dock position",
        "Where the panel opens next to the page",
        dock,
      ),
      settingRow("Panel size", null, size),
    ),
    ...devSettingsFields(),
  ];
}

/* Rows that `field()` put straight into a section go into one rounded group, so the sections
   of every panel (also the ones built in other files) share a look. */
function groupSections(body) {
  body.querySelectorAll(":scope > .fl").forEach((fl, n) => {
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

  /* Draw a tab. `keep` re-draws the one that is open in place (same scroll, same focused
     control) for panels that change their own rows. */
  function show(tab, keep) {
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
    [...tabs.children].forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const title = SETTINGS_TABS.find((t) => t[0] === tab)[2];
    const head = el("header");
    const h2 = el("h2", null, title);
    h2.id = "settings-title";
    head.append(h2, ib("close", "Close settings", closeView));
    const body = el("div", "settings-panel");
    body.id = "settings-panel";
    body.setAttribute("role", "tabpanel");
    body.setAttribute("aria-labelledby", "settings-tab-" + tab);
    if (tab === "shortcuts") {
      shortcutsHost = shortcutsPanel();
      body.append(shortcutsHost);
    } else {
      body.append(...panels[tab]());
      groupSections(body);
    }
    // A line under the title once the content scrolls beneath it.
    body.addEventListener(
      "scroll",
      () => head.classList.toggle("scrolled", body.scrollTop > 2),
      { passive: true },
    );
    content.replaceChildren(head, body);
    if (scroll) {
      body.scrollTop = scroll;
      head.classList.toggle("scrolled", scroll > 2);
    }
    if (focusKey) {
      const again = [
        ...body.querySelectorAll("button, input, select, textarea"),
      ].find(
        (c) => (c.getAttribute("aria-label") || c.textContent) === focusKey,
      );
      if (again) again.focus({ preventScroll: true });
    }
  }

  window.__reshowSettings = () => show(settingsTab, true);

  SETTINGS_TABS.forEach(([id, icon, label], index) => {
    const b = el("button", "settings-tab");
    b.type = "button";
    b.id = "settings-tab-" + id;
    b.dataset.tab = id;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-controls", "settings-panel");
    b.append(ic(icon), el("span", null, label));
    b.title = label; // the label is hidden when the dialog is very narrow
    b.onclick = () => show(id);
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
      show(SETTINGS_TABS[to][0]);
      tabs.children[to].focus();
      tabs.children[to].scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    tabs.append(b);
  });
  modal.append(nav, content);
  wrap.append(modal);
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
