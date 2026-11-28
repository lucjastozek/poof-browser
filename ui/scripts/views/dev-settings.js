/* ---------- settings > Developer: editor, Dev space and per-site overrides ---------- */
const THROTTLES = [
  ["off", "Off"],
  ["fast3g", "Fast 3G"],
  ["slow3g", "Slow 3G"],
  ["offline", "Offline"],
];
const USER_AGENTS = [
  ["", "Default"],
  [
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
    "Android",
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "iPhone",
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    "Firefox",
  ],
];
/* Ready-made combinations; the user's own are saved by the browser. */
const BUILTIN_PRESETS = [
  {
    name: "Slow 3G + mobile UA",
    throttle: "slow3g",
    user_agent: USER_AGENTS[1][0],
  },
  { name: "Offline", throttle: "offline", user_agent: "" },
  { name: "Desktop Firefox", throttle: "off", user_agent: USER_AGENTS[3][0] },
];

const pairsToText = (list, sep = "=") =>
  (list || []).map((p) => p.name + sep + p.value).join("\n");
const textToPairs = (text) =>
  text
    .split("\n")
    .map((line) => {
      const i = line.indexOf("=");
      return i > 0
        ? { name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() }
        : null;
    })
    .filter(Boolean);

function siteHost() {
  try {
    const u = new URL(S.url || "");
    return /^https?:$/.test(u.protocol) ? u.host.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

function devSettingsFields() {
  return [
    field(
      "Editor",
      settingRow(
        "Open files in",
        "Alt+click a source link in Developer tools (a stack trace or the Sources panel) to open it there",
        editorControl(),
      ),
      settingRow(
        "Project folder",
        "Where your source files live",
        projectInput(),
      ),
      projectReload(),
    ),
    field("Dev space", ...devSpaceRows()),
    field("Site overrides", ...siteOverrideRows()),
  ];
}

const saveProject = (change) => {
  Object.assign(S, change);
  send({
    cmd: "set_dev_project",
    folder: S.project_folder || "",
    reload: !!S.dev_reload,
    editor: S.editor || "vscode",
  });
};

function editorControl() {
  return segmented(
    [
      ["vscode", "VS Code"],
      ["cursor", "Cursor"],
    ],
    S.editor || "vscode",
    (k) => saveProject({ editor: k }),
    "Editor",
  );
}

function projectInput() {
  const input = el("input", "inp");
  input.type = "text";
  input.placeholder = "C:\\code\\my-app";
  input.value = S.project_folder || "";
  input.setAttribute("aria-label", "Project folder");
  input.onchange = () => saveProject({ project_folder: input.value.trim() });
  return input;
}

function projectReload() {
  return switchRow(
    "Reload Dev tabs on file changes",
    "Watches the project folder; off by default",
    S.dev_reload,
    (on) => saveProject({ dev_reload: on }),
  );
}

/* Choose any space as the Dev space, or let poof create one for the servers it finds. */
function devSpaceRows() {
  const select = el("select", "engine-select");
  select.setAttribute("aria-label", "Dev space");
  const none = el("option", null, "None");
  none.value = "";
  select.append(none);
  (S.spaces || []).forEach((sp) => {
    const o = el("option", null, sp.name);
    o.value = sp.id;
    select.append(o);
  });
  const exists =
    S.dev_space && (S.spaces || []).some((x) => x.id === S.dev_space);
  select.value = exists ? S.dev_space : "";
  select.onchange = () => {
    S.dev_space = select.value || null;
    send({ cmd: "set_dev_space", id: select.value || null });
    if (window.__reshowSettings) window.__reshowSettings();
  };
  const rows = [
    settingRow(
      "Space for development",
      "Its local tabs reload when project files change. poof also offers it when it finds a local server (ports 3000, 5173, 8080 and a few more)",
      select,
    ),
  ];
  if (!exists) {
    const create = el("button", "btn sm", "Create a Dev space");
    create.type = "button";
    create.onclick = () => {
      send({ cmd: "create_dev_space" });
      create.disabled = true;
    };
    rows.push(
      settingRow(
        "New Dev space",
        "A space with a tab for each running server",
        create,
      ),
    );
  }
  return rows;
}

function siteOverrideRows() {
  const host = siteHost();
  if (!host) {
    return [
      el(
        "p",
        "note intro",
        "Open a website, then come back here to set its overrides.",
      ),
    ];
  }
  const cur = () => ({
    throttle: "off",
    user_agent: "",
    cookies: [],
    storage: [],
    ...((S.site_overrides || {})[host] || {}),
  });
  let value = cur();
  const commit = () => {
    S.site_overrides = { ...(S.site_overrides || {}), [host]: value };
    send({ cmd: "set_site_override", host, value });
  };

  const ua = el("input", "inp");
  ua.type = "text";
  ua.placeholder = "Default user agent";
  ua.setAttribute("aria-label", "User agent");
  ua.value = value.user_agent;
  ua.onchange = () => {
    value = { ...value, user_agent: ua.value.trim() };
    commit();
  };
  const cookies = el("textarea", "inp");
  cookies.rows = 3;
  cookies.placeholder = "session=abc123";
  cookies.setAttribute("aria-label", "Cookies");
  cookies.value = pairsToText(value.cookies);
  cookies.onchange = () => {
    value = { ...value, cookies: textToPairs(cookies.value) };
    commit();
  };
  const storage = el("textarea", "inp");
  storage.rows = 3;
  storage.placeholder = "theme=dark";
  storage.setAttribute("aria-label", "Local storage");
  storage.value = pairsToText(value.storage);
  storage.onchange = () => {
    value = { ...value, storage: textToPairs(storage.value) };
    commit();
  };

  const throttle = segmented(
    THROTTLES,
    value.throttle,
    (k) => {
      value = { ...value, throttle: k };
      commit();
    },
    "Network throttling",
  );
  const uaChoices = segmented(
    USER_AGENTS,
    USER_AGENTS.some((u) => u[0] === value.user_agent) ? value.user_agent : "",
    (k) => {
      ua.value = k;
      value = { ...value, user_agent: k };
      commit();
    },
    "User agent presets",
  );

  const clear = el("button", "btn sm", "Clear and reload");
  clear.type = "button";
  clear.onclick = () => send({ cmd: "clear_site_data" });

  return [
    el(
      "p",
      "note intro",
      "Applies to " +
        host +
        " only. Cookies, storage and user agent reload the page.",
    ),
    settingRow("Network speed", null, throttle),
    settingRow("User agent", null, uaChoices),
    settingRow("Custom user agent", null, ua, true),
    settingRow("Cookies", "name=value, one per line", cookies, true),
    settingRow("Local storage", "key=value, one per line", storage, true),
    settingRow(
      "Presets",
      "Apply a saved speed and user agent, or type a name and press Enter to save the current ones",
      presetRow(
        host,
        () => value,
        (v) => {
          value = { ...value, throttle: v.throttle, user_agent: v.user_agent };
          commit();
          // A preset changes several controls at once: redraw the panel from the new state.
          if (window.__reshowSettings) window.__reshowSettings();
        },
      ),
      true,
    ),
    settingRow("Site data", "Cookies, storage and cache of this site", clear),
  ];
}

function presetRow(host, getValue, apply) {
  const row = el("div", "preset-row");
  const presets = [...BUILTIN_PRESETS, ...(S.override_presets || [])];
  presets.forEach((p) => {
    const b = el("button", "chip", p.name);
    b.type = "button";
    b.title = "Apply to " + host;
    b.onclick = () => apply(p);
    row.append(b);
  });
  const name = el("input", "inp");
  name.type = "text";
  name.placeholder = "Save these as a preset…";
  name.setAttribute("aria-label", "Preset name");
  name.onkeydown = (e) => {
    if (e.key !== "Enter" || !name.value.trim()) return;
    const v = getValue();
    const next = [
      ...(S.override_presets || []),
      {
        name: name.value.trim(),
        throttle: v.throttle,
        user_agent: v.user_agent,
      },
    ];
    S.override_presets = next;
    send({ cmd: "set_override_presets", presets: next });
    name.value = "";
  };
  row.append(name);
  return row;
}
