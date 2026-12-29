/* settings > Developer: per-site overrides (network speed, user agent, cookies, storage) and presets. */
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

/* Name=value pairs as one line each, and back. */
const pairsToText = (list) =>
  (list || []).map((p) => p.name + "=" + p.value).join("\n");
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

/* A text area of "name=value" lines; `onChange` gets the parsed pairs. */
function pairsArea(label, placeholder, pairs, onChange) {
  const area = el("textarea", "inp");
  area.rows = 3;
  area.placeholder = placeholder;
  area.setAttribute("aria-label", label);
  area.value = pairsToText(pairs);
  area.onchange = () => onChange(textToPairs(area.value));
  return area;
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
  let value = {
    throttle: "off",
    user_agent: "",
    cookies: [],
    storage: [],
    ...((S.site_overrides || {})[host] || {}),
  };
  const change = (patch) => {
    value = { ...value, ...patch };
    S.site_overrides = { ...(S.site_overrides || {}), [host]: value };
    send({ cmd: "set_site_override", host, value });
  };

  const ua = el("input", "inp");
  ua.type = "text";
  ua.placeholder = "Default user agent";
  ua.setAttribute("aria-label", "User agent");
  ua.value = value.user_agent;
  ua.onchange = () => change({ user_agent: ua.value.trim() });
  const cookies = pairsArea(
    "Cookies",
    "session=abc123",
    value.cookies,
    (pairs) => change({ cookies: pairs }),
  );
  const storage = pairsArea(
    "Local storage",
    "theme=dark",
    value.storage,
    (pairs) => change({ storage: pairs }),
  );
  const throttle = segmented(
    THROTTLES,
    value.throttle,
    (k) => change({ throttle: k }),
    "Network throttling",
  );
  const uaChoices = segmented(
    USER_AGENTS,
    USER_AGENTS.some((u) => u[0] === value.user_agent) ? value.user_agent : "",
    (k) => {
      ua.value = k;
      change({ user_agent: k });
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
          change({ throttle: v.throttle, user_agent: v.user_agent });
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
