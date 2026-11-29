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

/* The search engine for text typed in the address bar. */
function searchEngineRow() {
  const select = el("select", "engine-select");
  select.setAttribute("aria-label", "Search engine");
  (S.search_engines || []).forEach(({ id, name }) => {
    const o = el("option", null, name);
    o.value = id;
    o.selected = id === S.search_engine;
    select.append(o);
  });
  select.onchange = () => {
    S.search_engine = select.value;
    send({ cmd: "set_search_engine", id: select.value });
  };
  return settingRow(
    "Search engine",
    "Used when you type something that is not an address",
    select,
  );
}

function generalPanel() {
  const toggle = (key, cmd, label, hint, after) =>
    switchRow(label, hint, S[key], (on) => {
      S[key] = on;
      send({ cmd, on });
      if (after) after(on);
    });
  return [
    field(
      "Browsing",
      searchEngineRow(),
      toggle(
        "auto_pip",
        "set_auto_pip",
        "Picture in picture",
        "Pop out a playing video when you leave its tab",
      ),
      toggle(
        "restore_tabs",
        "set_restore_tabs",
        "Restore tabs on startup",
        "Reopen the tabs you had open when you last closed poof",
      ),
    ),
    scheduleField(),
    defaultBrowserSettingsField(),
    updateStatusField(),
    field(
      "Experimental",
      toggle(
        "mini_window",
        "set_mini_window",
        "Mini window",
        "Open links from other apps in a small window, and add a quick search window to the command bar",
      ),
      toggle(
        "peek_links",
        "set_peek_links",
        "Peek links",
        "Alt+click a link to preview it over the page",
      ),
    ),
    field(
      "Feedback",
      switchRow(
        "Sound",
        "A very quiet tick when you drop a tab onto Pinned",
        S.feedback_sound,
        (on) => {
          S.feedback_sound = on;
          send({ cmd: "set_feedback", sound: on });
          if (on) window.__feedback();
        },
      ),
    ),
  ];
}

/* "At [time range], open [space]": checked once, when poof opens. */
function scheduleField() {
  const rules = (S.schedules || []).map((r) => ({ ...r }));
  const list = el("div", "sched-list");
  const commit = () => {
    S.schedules = rules.map((r) => ({ ...r }));
    send({ cmd: "set_schedules", rules });
  };
  const time = (value, label, set) => {
    const i = el("input", "inp sched-time");
    i.type = "time";
    i.value = value;
    i.setAttribute("aria-label", label);
    i.onchange = () => {
      if (i.value) set(i.value);
      else i.value = value;
    };
    return i;
  };
  let paint = () => {
    list.replaceChildren(
      ...rules.map((r, i) => {
        const row = el("div", "sched-row");
        const sel = el("select", "engine-select");
        sel.setAttribute("aria-label", "Space to open");
        (S.spaces || []).forEach((sp) => {
          const o = el("option", null, sp.name);
          o.value = sp.id;
          sel.append(o);
        });
        sel.value = r.space;
        sel.onchange = () => {
          r.space = sel.value;
          commit();
        };
        row.append(
          el("span", "sched-word", "At"),
          time(r.start, "Start time", (v) => {
            r.start = v;
            commit();
          }),
          el("span", "sched-word", "to"),
          time(r.end, "End time", (v) => {
            r.end = v;
            commit();
          }),
          el("span", "sched-word", "open"),
          sel,
          ib("close", "Remove schedule", () => {
            rules.splice(i, 1);
            commit();
            paint();
          }),
        );
        return row;
      }),
    );
  };
  const add = el("button", "btn sm", "Add a schedule");
  add.type = "button";
  const MAX_RULES = 20;
  const syncAdd = () => {
    const none = !(S.spaces || []).length;
    add.disabled = none || rules.length >= MAX_RULES;
    add.title = none
      ? "Create a space first"
      : rules.length >= MAX_RULES
        ? "You can have up to " + MAX_RULES + " schedules"
        : "";
  };
  add.onclick = () => {
    if (add.disabled) return;
    rules.push({ start: "09:00", end: "17:00", space: S.current });
    commit();
    paint();
  };
  const paintAll = paint;
  paint = () => {
    paintAll();
    syncAdd();
  };
  paint();
  return field(
    "Space schedule",
    el(
      "p",
      "note intro",
      "When you open poof during a time range, it opens that space instead of the last one. The first matching rule wins.",
    ),
    list,
    actions(add),
  );
}

function appearancePanel() {
  const theme = segmented(
    [
      ["system", "System", "computer"],
      ["light", "Light", "sun"],
      ["dark", "Dark", "moon"],
    ],
    S.theme,
    (k) => {
      S.theme = k;
      lastKey = "";
      applyMode(k);
      send({ cmd: "set_theme", theme: k });
    },
    "Theme",
  );
  const compact = switchRow(
    "Compact sidebar",
    "Keep an icon-only sidebar when it is open",
    S.sidebar_compact,
    (on) => {
      S.sidebar_compact = on;
      document.body.classList.toggle(
        "compact",
        on && !document.body.classList.contains("collapsed"),
      );
      send({ cmd: "sidebar_compact", compact: on });
    },
  );
  return [
    field(
      "Interface",
      settingRow("Theme", "Follow the system or pick one", theme),
      compact,
      settingRow(
        "Interface size",
        "Scales the sidebar and its text",
        uiScaleControl(),
      ),
      switchRow(
        "High contrast",
        "Stronger text, borders and focus rings",
        S.high_contrast,
        (on) => {
          S.high_contrast = on;
          document.documentElement.dataset.contrast = on ? "high" : "normal";
          send({ cmd: "set_high_contrast", on });
        },
      ),
    ),
    field("Reading view (F9)", ...readingControls()),
    field("Site zoom", siteZoomControl()),
  ];
}

const UI_SCALE_CHOICES = [90, 100, 110, 120, 130];
const READING_SIZES = [
  ["16", "S"],
  ["19", "M"],
  ["22", "L"],
  ["26", "XL"],
];
const READING_SPACING = [
  ["145", "Tight"],
  ["165", "Normal"],
  ["190", "Relaxed"],
];
const READING_WIDTHS = [
  ["52", "Narrow"],
  ["66", "Medium"],
  ["84", "Wide"],
];

/** The preset whose number is closest to `value`, as the string segmented() compares. */
const nearestChoice = (choices, value) =>
  choices.reduce((best, c) =>
    Math.abs(+c[0] - value) < Math.abs(+best[0] - value) ? c : best,
  )[0];

function uiScaleControl() {
  return segmented(
    UI_SCALE_CHOICES.map((p) => [String(p), `${p}%`]),
    String(S.ui_scale || 100),
    (k) => {
      S.ui_scale = +k;
      send({ cmd: "set_ui_scale", percent: +k });
    },
    "Interface size",
  );
}

function readingControls() {
  const save = (change) => {
    S.reading = { ...S.reading, ...change };
    send({ cmd: "set_reading_prefs", prefs: S.reading });
  };
  const r = S.reading || { font: "serif", size: 19, spacing: 165, width: 66 };
  const group = (label, choices, current, key) =>
    segmented(
      choices,
      nearestChoice(choices, current),
      (k) => save({ [key]: +k }),
      label,
    );
  return [
    settingRow(
      "Font",
      null,
      segmented(
        [
          ["serif", "Serif"],
          ["sans", "Sans"],
          ["mono", "Mono"],
        ],
        r.font,
        (k) => save({ font: k }),
        "Reading font",
      ),
    ),
    settingRow(
      "Text size",
      null,
      group("Reading text size", READING_SIZES, r.size, "size"),
    ),
    settingRow(
      "Line spacing",
      null,
      group("Reading line spacing", READING_SPACING, r.spacing, "spacing"),
    ),
    settingRow(
      "Column width",
      null,
      group("Reading column width", READING_WIDTHS, r.width, "width"),
    ),
  ];
}

function siteZoomControl() {
  const count = Object.keys(S.site_zoom || {}).length;
  const reset = el("button", "btn sm", "Reset all");
  reset.type = "button";
  reset.disabled = !count;
  const none =
    "Zoom a page with Ctrl + scroll or Ctrl +/- and poof remembers it for that site";
  const row = settingRow(
    "Remembered zoom",
    count
      ? `${count} site${count === 1 ? "" : "s"} remember their zoom (Ctrl + scroll, Ctrl +/-)`
      : none,
    reset,
  );
  reset.onclick = () => {
    send({ cmd: "clear_site_zoom" });
    S.site_zoom = {};
    reset.disabled = true;
    row.querySelector("small").textContent = none;
  };
  return row;
}

function privacyPanel() {
  const retention = S.profile_cleanup || {};
  const values = {
    tab_retention_hours: String(retention.tab_retention_hours ?? 48),
    cookie_retention_hours: String(retention.cookie_retention_hours ?? 0),
    cache_retention_hours: String(retention.cache_retention_hours ?? 0),
    history_retention_hours: String(retention.history_retention_hours ?? 0),
  };
  const save = () =>
    send({
      cmd: "update_profile_cleanup",
      ...Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, Number(v)]),
      ),
    });
  const labels = {
    tab_retention_hours: "Inactive tabs",
    cookie_retention_hours: "Cookies",
    cache_retention_hours: "Cache",
    history_retention_hours: "Browsing history",
  };
  const retentionControl = (key, allowOff) =>
    retentionPills(labels[key], values[key], allowOff, (value) => {
      values[key] = value;
      save();
    });
  return [
    passwordSettingsField(),
    field(
      "Automatic cleanup",
      el(
        "p",
        "note intro",
        "Choose how long data stays in this profile before it is cleared.",
      ),
      settingRow(
        "Inactive tabs",
        "Close tabs after they have been unused",
        retentionControl("tab_retention_hours", false),
      ),
      settingRow(
        "Cookies",
        "May sign you out of websites",
        retentionControl("cookie_retention_hours", true),
      ),
      settingRow(
        "Cache",
        "Remove older cached files",
        retentionControl("cache_retention_hours", true),
      ),
      settingRow(
        "Browsing history",
        "Remove older history entries",
        retentionControl("history_retention_hours", true),
      ),
    ),
    el(
      "p",
      "panel-foot",
      "Settings are shared by every space using this profile. Pinned tabs and favorites are exempt from automatic closing.",
    ),
  ];
}

/* ---- import from other browsers ---- */
let importBusy = false;
let importUis = []; // the buttons and status lines of the import panel that is open

/* The native side reports when it is done (also if the panel was closed meanwhile). */
window.__importFinished = ({ ok, message }) => {
  importBusy = false;
  for (const ui of importUis) {
    if (!ui.status.isConnected) continue;
    ui.run.disabled = false;
    ui.status.textContent = message;
    ui.status.classList.toggle("error", !ok);
  }
  if (window.__toast) window.__toast(message);
};

function importPanel() {
  const choice = { spaces: true, passwords: true };
  const status = el("div", "note", importBusy ? "Importing…" : "");
  status.setAttribute("role", "status");
  const run = btn("primary", "Import from Arc", () => {
    if (importBusy) return;
    importBusy = true;
    run.disabled = true;
    status.classList.remove("error");
    status.textContent = "Importing…";
    send({ cmd: "import_arc", ...choice });
  });
  run.disabled = importBusy;
  const chromeStatus = el("div", "note", "");
  chromeStatus.setAttribute("role", "status");
  const chromeRun = btn("primary", "Import from Chrome", () => {
    if (importBusy) return;
    importBusy = true;
    chromeRun.disabled = true;
    chromeStatus.classList.remove("error");
    chromeStatus.textContent = "Importing…";
    send({ cmd: "import_chrome" });
  });
  chromeRun.disabled = importBusy;
  importUis = [
    { run, status },
    { run: chromeRun, status: chromeStatus },
  ];
  return [
    ...backupSection(),
    field(
      "Arc",
      el(
        "p",
        "note intro",
        "Quit Arc first so its saved passwords can be read. Nothing here is replaced: spaces, profiles and passwords you already have are kept.",
      ),
      switchRow(
        "Profiles, spaces and tabs",
        "Spaces with their pinned tabs and folders, favorites, and the profiles they use",
        choice.spaces,
        (on) => (choice.spaces = on),
      ),
      switchRow(
        "Passwords",
        "Saved logins of each Arc profile (Windows only)",
        choice.passwords,
        (on) => (choice.passwords = on),
      ),
      actions(run, status),
    ),
    field(
      "Chrome",
      el(
        "p",
        "note intro",
        "Quit Chrome first. Chrome 127 and newer encrypt saved passwords in a way poof cannot open yet, so most of them are skipped and reported in the result.",
      ),
      actions(chromeRun, chromeStatus),
    ),
  ];
}

/* ---- backup: everything that is yours, in one file; import shows a preview first ---- */
const BACKUP_PARTS = [
  ["spaces", "Spaces", "Pinned tabs and folders of every space"],
  ["favorites", "Favorites", "Sites kept at the top of the sidebar"],
  ["boosts", "Boosts", "Your styles, scripts and hidden elements per site"],
  ["links", "Air Traffic Control", "Which links open in which space"],
  ["shortcuts", "Keyboard shortcuts", "Only the ones you changed"],
  ["schedules", "Space schedule", "Which space opens at what time"],
];
let backupUi = null; // the panel that is open: its status line, buttons and preview area
let backupPreview = null;

window.__backupDone = ({ ok, message }) => {
  if (backupUi && backupUi.status.isConnected) {
    backupUi.busy(false);
    backupUi.status.textContent = message;
    backupUi.status.classList.toggle("error", !ok);
    if (ok && backupUi.restoring) {
      backupPreview = null;
      backupUi.drawChooser();
      backupUi.status.textContent = message;
    }
  }
  if (window.__toast) window.__toast(message);
};
window.__backupPreview = (p) => {
  if (!backupUi || !backupUi.status.isConnected) return;
  backupUi.busy(false);
  backupUi.status.classList.toggle("error", !p.ok);
  backupUi.status.textContent = p.ok ? "" : p.message;
  if (!p.ok) return;
  backupPreview = p;
  backupUi.drawPreview();
};

function backupSection() {
  const status = el("div", "note");
  status.setAttribute("role", "status");
  const exportChoice = new Set(BACKUP_PARTS.map((p) => p[0]));
  const exportBtn = btn("primary", "Export backup", () => {
    if (!exportChoice.size) return;
    ui.busy(true);
    ui.restoring = false;
    status.classList.remove("error");
    status.textContent = "Saving…";
    send({ cmd: "export_backup", categories: [...exportChoice] });
  });
  const host = el("div", "backup-host");
  const ui = {
    status,
    restoring: false,
    busy: (on) =>
      host.querySelectorAll("button").forEach((b) => (b.disabled = on)) ||
      (exportBtn.disabled = on),
    drawChooser,
    drawPreview,
  };
  backupUi = ui;

  function drawChooser() {
    const input = el("input");
    input.type = "file";
    input.accept = ".poof,.json,application/json";
    input.hidden = true;
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        status.classList.add("error");
        status.textContent = "That file is too large to be a backup.";
        return;
      }
      ui.busy(true);
      ui.restoring = false;
      status.classList.remove("error");
      status.textContent = "Reading…";
      send({ cmd: "preview_backup", data: await file.text() });
    };
    host.replaceChildren(
      el(
        "p",
        "note intro",
        "Choose a backup file to see what is in it. Nothing changes until you confirm.",
      ),
      actions(btn("", "Choose a backup…", () => input.click())),
      input,
    );
  }

  function drawPreview() {
    const p = backupPreview;
    const choice = {
      spaces: new Set(p.spaces.map((s) => s.key)),
      favorites: p.favorites > 0,
      boosts: p.boosts.total > 0,
      replace_boosts: false,
      links: p.links > 0,
      shortcuts: p.shortcuts > 0,
      schedules: p.schedules > 0,
      existing: "merge",
    };
    const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
    const rows = [];
    const when = p.created
      ? new Date(p.created * 1000).toLocaleDateString()
      : "";
    rows.push(
      el(
        "p",
        "note intro",
        "Backup" +
          (when ? " from " + when : "") +
          ". Pick what to bring in. Everything you have now stays as it is.",
      ),
    );
    if (p.spaces.length) {
      rows.push(
        el(
          "div",
          "note",
          p.has_space_content
            ? "Spaces"
            : "Spaces (names only, so rules and schedules have somewhere to point)",
        ),
      );
      for (const s of p.spaces) {
        const detail =
          s.profile +
          " · " +
          plural(s.tabs, "tab", "tabs") +
          ", " +
          plural(s.folders, "folder", "folders") +
          (s.exists
            ? " · already here" +
              (s.tabs ? ", " + plural(s.new_tabs, "new tab", "new tabs") : "")
            : " · new");
        rows.push(
          switchRow(s.name, detail, true, (on) =>
            on ? choice.spaces.add(s.key) : choice.spaces.delete(s.key),
          ),
        );
      }
      if (p.spaces.some((s) => s.exists))
        rows.push(
          segmented(
            [
              ["merge", "Merge"],
              ["separate", "Keep both"],
              ["skip", "Skip"],
            ],
            "merge",
            (v) => (choice.existing = v),
            "When a space already exists",
          ),
          el(
            "p",
            "note",
            "Merge adds only the tabs and folders you do not have. Keep both makes a second space with a number after its name.",
          ),
        );
    }
    const part = (key, label, hint, count) =>
      count > 0 &&
      rows.push(switchRow(label, hint, true, (on) => (choice[key] = on)));
    part(
      "favorites",
      "Favorites",
      plural(p.favorites, "site", "sites"),
      p.favorites,
    );
    part(
      "boosts",
      "Boosts",
      plural(p.boosts.new, "new", "new") +
        ", " +
        p.boosts.same +
        " already here, " +
        p.boosts.changed +
        " different",
      p.boosts.total,
    );
    if (p.boosts.changed > 0)
      rows.push(
        switchRow(
          "Replace my boosts for the same sites",
          "Off keeps yours when a site has a boost in both",
          false,
          (on) => (choice.replace_boosts = on),
        ),
      );
    part(
      "links",
      "Air Traffic Control",
      plural(p.links, "rule", "rules"),
      p.links,
    );
    part(
      "shortcuts",
      "Keyboard shortcuts",
      plural(p.shortcuts, "change", "changes"),
      p.shortcuts,
    );
    part(
      "schedules",
      "Space schedule",
      plural(p.schedules, "entry", "entries"),
      p.schedules,
    );
    const go = btn("primary", "Import", () => {
      ui.busy(true);
      ui.restoring = true;
      status.classList.remove("error");
      status.textContent = "Importing…";
      send({ cmd: "apply_backup", ...choice, spaces: [...choice.spaces] });
    });
    const cancel = btn("", "Cancel", () => {
      backupPreview = null;
      status.textContent = "";
      drawChooser();
    });
    host.replaceChildren(...rows, actions(go, cancel));
  }

  if (backupPreview) drawPreview();
  else drawChooser();
  const exportRows = BACKUP_PARTS.map(([key, label, hint]) =>
    switchRow(label, hint, true, (on) =>
      on ? exportChoice.add(key) : exportChoice.delete(key),
    ),
  );
  return [
    field(
      "Back up",
      el(
        "p",
        "note intro",
        "Saves a .poof file to your Downloads folder. Passwords, cookies, history and open tabs are not included.",
      ),
      ...exportRows,
      actions(exportBtn, status),
    ),
    field("Restore", host),
  ];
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

/* ---- keyboard shortcuts ---- */
const CODE_NAMES = {
  Tab: "Tab",
  Enter: "Enter",
  Space: "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  Semicolon: ";",
  Equal: "=",
  Comma: ",",
  Minus: "-",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  BracketLeft: "[",
  Backslash: "\\",
  BracketRight: "]",
  Quote: "'",
};
/* The chord key for a keyboard event, in the same spelling the browser uses. */
function chordKey(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return CODE_NAMES[code] || null;
}
const KEY_GLYPHS = { Left: "←", Right: "→", Up: "↑", Down: "↓" };

function chordNode(chord) {
  const box = el("span", "sc-chord");
  if (!chord) {
    box.append(el("span", "sc-none", "Not set"));
    return box;
  }
  chord
    .split("+")
    .forEach((k) => box.append(el("kbd", null, KEY_GLYPHS[k] || k)));
  return box;
}

function shortcutsPanel() {
  const host = el("div", "sc");
  let capturing = null;
  let hint = "";
  let resetTimer = 0;

  const stop = () => {
    if (!capturing) return;
    capturing = null;
    hint = "";
    removeEventListener("keydown", onKey, true);
    removeEventListener("blur", stop);
    send({ cmd: "shortcut_capture", active: false });
    paint();
  };
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return stop();
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    if (
      (e.key === "Backspace" || e.key === "Delete") &&
      !(e.ctrlKey || e.altKey || e.shiftKey)
    ) {
      const id = capturing;
      stop();
      return send({ cmd: "set_shortcut", id, chord: "" });
    }
    const key = chordKey(e.code);
    if (!key) return;
    if (!(e.ctrlKey || e.altKey || /^F\d+$/.test(key))) {
      hint = "Include Ctrl or Alt, or use a function key.";
      return paint();
    }
    const chord = [
      e.ctrlKey && "Ctrl",
      e.altKey && "Alt",
      e.shiftKey && "Shift",
      key,
    ]
      .filter(Boolean)
      .join("+");
    const id = capturing;
    stop();
    send({ cmd: "set_shortcut", id, chord });
  };
  const start = (id) => {
    if (capturing) stop();
    capturing = id;
    hint = "";
    send({ cmd: "shortcut_capture", active: true });
    addEventListener("keydown", onKey, true);
    addEventListener("blur", stop);
    paint();
  };
  window.__stopShortcutCapture = stop;

  function row(item) {
    const recording = capturing === item.id;
    const r = el("div", "sc-row");
    r.setAttribute("role", "row");
    const key = el("button", "sc-key" + (recording ? " recording" : ""));
    key.type = "button";
    key.setAttribute(
      "aria-label",
      "Shortcut for " +
        item.label +
        ": " +
        (item.chord || "not set") +
        ". Click to change.",
    );
    if (recording) {
      key.append(el("span", "sc-prompt", hint || "Press keys…"));
    } else {
      key.append(chordNode(item.chord), ic("pencil", 14));
      key.lastChild.classList.add("sc-edit");
    }
    key.onclick = () => (recording ? stop() : start(item.id));
    const reset = el("span", "sc-reset");
    if (item.chord !== item.default && !recording) {
      const b = el("button", "ib");
      b.type = "button";
      b.title =
        "Reset to default" +
        (item.default ? " (" + item.default + ")" : " (none)");
      b.setAttribute("aria-label", "Reset " + item.label + " to default");
      b.append(ic("refresh-2", 15));
      b.onclick = () => send({ cmd: "reset_shortcut", id: item.id });
      reset.append(b);
    }
    const label = el("span", "sc-label", item.label);
    label.title = item.label;
    r.append(label, key, reset);
    return r;
  }

  function paint() {
    const groups = new Map();
    (S.shortcuts || []).forEach((item) => {
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
    });
    const top = el("div", "sc-top");
    // Two clicks to reset everything, like the delete buttons elsewhere (no confirm() here).
    const resetAll = btn("ghost sm", "Reset all", () => {
      if (!resetAll.classList.contains("sure")) {
        resetAll.classList.remove("ghost");
        resetAll.classList.add("sure", "danger");
        resetAll.textContent = "Click again to reset all";
        resetTimer = setTimeout(() => paint(), 3000);
        return;
      }
      clearTimeout(resetTimer);
      send({ cmd: "reset_shortcuts" });
    });
    resetAll.type = "button";
    top.append(
      el(
        "p",
        "note",
        capturing
          ? "Press the new keys. Backspace removes the shortcut, Esc cancels."
          : "Click a shortcut to change it.",
      ),
      resetAll,
    );
    host.replaceChildren(top);
    groups.forEach((items, group) => {
      const section = el("section", "sc-group");
      const rows = el("div", "sgroup");
      rows.append(...items.map(row));
      section.append(el("h3", null, group), rows);
      host.append(section);
    });
  }
  paint();
  host._repaint = () => {
    if (!capturing) paint();
  };
  return host;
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
