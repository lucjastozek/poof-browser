/* The browser commands the command palette runs (">" shows only these). Rows are [title, icon, run, keywords]. */
function paletteCommands() {
  const act = (cmd) => () => go(cmd);
  const list = [
    ...browserCommandRows(act),
    ...settingsTabRows(),
    ...spaceSwitchRows(act),
    ...miniWindowRows(act),
    ...tailCommandRows(act),
    ...activeTabRows(act),
  ];
  return list.map(([t, i, run, kw]) => ({
    group: "Commands",
    ic: i,
    t,
    sub: "Command",
    kw: t + " " + kw,
    run,
  }));
}

function browserCommandRows(act) {
  return [
    ["New space", "add", () => openView("space:add"), "create"],
    ["Edit current space", "pencil", () => openView("space:edit"), "rename"],
    ["Settings", "settings-3", () => openView("settings"), "preferences"],
    [
      "Welcome tour",
      "sparkles",
      () => openView("welcome"),
      "setup intro guide help",
    ],
    ["Extensions", "plugin-2", () => openView("ext"), "addons"],
    [
      "History",
      "time",
      () => {
        closeView();
        window.__toggleHistory && window.__toggleHistory();
      },
      "visited",
    ],
    [
      "Downloads",
      "download-2",
      () => {
        closeView();
        window.__toggleDownloads && window.__toggleDownloads();
      },
      "files",
    ],
    ["Go back", "arrow-left", act({ cmd: "back" }), "previous"],
    ["Go forward", "arrow-right", act({ cmd: "forward" }), "next"],
    ["Reload page", "refresh-1", act({ cmd: "reload" }), "refresh"],
    ["Take a screenshot", "camera", act({ cmd: "capture" }), "capture"],
    ["Reading view", "eye", act({ cmd: "reading_toggle" }), "reader text"],
    ["Developer tools", "code", act({ cmd: "devtools_toggle" }), "inspect"],
    [
      "Zap an element on this page",
      "magic-2",
      act({ cmd: "start_zap" }),
      "boost hide",
    ],
    [
      S.sidebar_collapsed ? "Show sidebar" : "Hide sidebar",
      "sidebar-left-close",
      act({ cmd: "sidebar_collapsed", collapsed: !S.sidebar_collapsed }),
      "collapse",
    ],
    [
      "Theme: light",
      "sun",
      act({ cmd: "set_theme", theme: "light" }),
      "appearance",
    ],
    [
      "Theme: dark",
      "sun",
      act({ cmd: "set_theme", theme: "dark" }),
      "appearance",
    ],
    [
      "Theme: system",
      "sun",
      act({ cmd: "set_theme", theme: "system" }),
      "appearance",
    ],
  ];
}

function settingsTabRows() {
  return SETTINGS_TABS.map(([id, icon, label]) => [
    "Settings: " + label,
    icon,
    () => {
      settingsTab = id;
      openView("settings");
    },
    "",
  ]);
}

function spaceSwitchRows(act) {
  return (S.spaces || [])
    .filter((sp) => sp.id !== S.current)
    .map((sp) => [
      "Switch to space: " + sp.name,
      "arrow-right",
      act({ cmd: "switch_space", id: sp.id, keep_focus: false }),
      "",
    ]);
}

function miniWindowRows(act) {
  if (!S.mini_window) return [];
  return [
    [
      "Quick search window",
      "search",
      act({ cmd: "open_mini" }),
      "mini little arc",
    ],
  ];
}

function tailCommandRows(act) {
  return [
    [
      "Open PDF tools",
      "external-link",
      () => go({ cmd: "new_tab", input: "poof://pdf" }),
      "pdf documents convert merge",
    ],
    [
      "Undo last close or delete",
      "undo",
      act({ cmd: "undo" }),
      "restore reopen",
    ],
    [
      "Show empty-list tips again",
      "star",
      act({ cmd: "reset_hints" }),
      "hints favorites pinned reset",
    ],
  ];
}

function activeTabRows(act) {
  if (!S.active) return [];
  return [
    ["Close tab", "close", act({ cmd: "close_tab", id: S.active }), ""],
    [
      "Add tab to favorites",
      "star",
      act({ cmd: "fav_tab", id: S.active }),
      "bookmark",
    ],
  ];
}

