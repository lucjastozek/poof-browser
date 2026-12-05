/* ---------- command palette: what it finds and runs ----------
   Items are { group, t (title), sub (second line), run } plus either `ic` (an icon name) or `fav`
   (a tab, bookmark or site, drawn with its favicon). command-palette.js ranks and draws them. */

const looksUrl = (q) =>
  /^https?:\/\//i.test(q) ||
  /^localhost/.test(q) ||
  /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(q);

/* Browser commands the palette can run (">" shows only these). */
function paletteCommands() {
  const act = (cmd) => () => go(cmd);
  const list = [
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
  SETTINGS_TABS.forEach(([id, icon, label]) =>
    list.push([
      "Settings: " + label,
      icon,
      () => {
        settingsTab = id;
        openView("settings");
      },
      "",
    ]),
  );
  (S.spaces || []).forEach((sp) => {
    if (sp.id !== S.current)
      list.push([
        "Switch to space: " + sp.name,
        "arrow-right",
        act({ cmd: "switch_space", id: sp.id, keep_focus: false }),
        "",
      ]);
  });
  if (S.mini_window)
    list.push([
      "Quick search window",
      "search",
      act({ cmd: "open_mini" }),
      "mini little arc",
    ]);
  list.push([
    "Open PDF tools",
    "external-link",
    () => go({ cmd: "new_tab", input: "poof://pdf" }),
    "pdf documents convert merge",
  ]);
  list.push([
    "Undo last close or delete",
    "undo",
    act({ cmd: "undo" }),
    "restore reopen",
  ]);
  list.push([
    "Show empty-list tips again",
    "star",
    act({ cmd: "reset_hints" }),
    "hints favorites pinned reset",
  ]);
  if (S.active) {
    list.push(
      ["Close tab", "close", act({ cmd: "close_tab", id: S.active }), ""],
      [
        "Add tab to favorites",
        "star",
        act({ cmd: "fav_tab", id: S.active }),
        "bookmark",
      ],
    );
  }
  return list.map(([t, i, run, kw]) => ({
    group: "Commands",
    ic: i,
    t,
    sub: "Command",
    kw: t + " " + kw,
    run,
  }));
}

/* Every search word must appear; earlier and prefix matches rank higher. */
function rank(text, words) {
  const low = text.toLowerCase();
  let score = 0;
  for (const w of words) {
    const at = low.indexOf(w);
    if (at < 0) return -1;
    score += at === 0 ? 0 : at < 12 ? 1 : 2;
  }
  return score;
}
function pick(list, textOf, words, max) {
  return list
    .map((x, i) => [rank(textOf(x), words), i, x])
    .filter((r) => r[0] >= 0)
    .sort((p, q) => p[0] - q[0] || p[1] - q[1])
    .slice(0, max)
    .map((r) => r[2]);
}

/* The address without its scheme and trailing slash, for the second line of a row. */
const shortUrl = (url) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

function tabItem(t, group) {
  return {
    group,
    fav: t,
    t: t.title || pretty(t.url),
    sub: shortUrl(t.url),
    run: () => go({ cmd: "select_tab", id: t.id }),
  };
}

/* The host of a URL without "www.", or "" when it does not parse. */
function bareHost(url) {
  try {
    return new URL(url).host.toLowerCase().replace(/^www\./, "");
  } catch (_) {
    return "";
  }
}

/* Popular sites (popular-sites.js) that the text starts or continues. A site's own name (the part
   before the first dot) ranks above a match anywhere else in its domain; within a tier the list's order
   decides. Sites the user already has open, bookmarked or visited are not repeated here. Needs at least
   two characters, so one letter does not list the whole list. */
function popularItems(text, skipHosts) {
  const typed = text
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "");
  if (typed.length < 2 || /\s/.test(typed)) return [];
  const hits = [];
  POPULAR_SITES.forEach((domain, rank) => {
    if (skipHosts.has(domain)) return;
    const name = domain.split(".")[0];
    let tier = -1;
    if (name.startsWith(typed)) tier = 0;
    else if (domain.startsWith(typed)) tier = 1;
    else if (domain.includes(typed)) tier = 2;
    if (tier >= 0) hits.push({ tier, rank, domain });
  });
  hits.sort((a, b) => a.tier - b.tier || a.rank - b.rank);
  // The same favicon lookup as the visited sites: the site's own /favicon.ico and friends.
  return hits.slice(0, 5).map((h) => ({
    group: "Popular sites",
    fav: { url: "https://" + h.domain + "/", favicon: null },
    t: h.domain,
    sub: "",
    run: () => go({ cmd: "new_tab", input: "https://" + h.domain + "/" }),
  }));
}

/* Everything the query matches: the browser's own pages first, then the sites the user visited, then
   popular sites, then history. Nothing is offered before the user types. A leading ">" limits the list
   to commands. */
function searchItems(txt, historyRows) {
  const only = txt.startsWith(">");
  const term = (only ? txt.slice(1) : txt).trim();
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  if (only) return pick(paletteCommands(), (c) => c.kw, words, 12);
  const looks = looksUrl(txt);
  const items = [
    {
      group: "Go to",
      ic: looks ? "external-link" : "search",
      t: looks ? "Go to " + txt : "Search for “" + txt + "”",
      sub: "",
      run: () => go({ cmd: "new_tab", input: txt }),
    },
  ];
  const seen = new Set();
  const text = (t) => (t.title || "") + " " + t.url;
  pick(S.tabs, text, words, 4).forEach((t) => {
    seen.add(t.url);
    items.push(tabItem(t, "Tabs"));
  });
  pick([...S.favorites, ...S.pinned], text, words, 4).forEach((t) => {
    seen.add(t.url);
    items.push(tabItem(t, "Bookmarks"));
  });
  pick(paletteCommands(), (c) => c.kw, words, 4).forEach((c) => items.push(c));
  pick(S.suggestions, (x) => x.label + " " + x.url, words, 3).forEach((x) => {
    seen.add(x.url);
    items.push({
      group: "Visited sites",
      fav: x,
      t: x.label,
      sub: shortUrl(x.url),
      run: () => go({ cmd: "new_tab", input: x.url }),
    });
  });
  const known = new Set(
    [...S.tabs, ...S.suggestions, ...S.favorites, ...S.pinned].map((t) =>
      bareHost(t.url),
    ),
  );
  items.push(...popularItems(txt, known));
  const fresh = historyRows.filter((h) => !seen.has(h.url));
  pick(fresh, (h) => (h.title || "") + " " + h.url, words, 5).forEach((h) =>
    items.push({
      group: "History",
      fav: h,
      t: h.title || pretty(h.url),
      sub: shortUrl(h.url),
      run: () => go({ cmd: "new_tab", input: h.url }),
    }),
  );
  return items;
}
