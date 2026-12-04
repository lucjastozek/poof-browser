/* settings: the Appearance tab (theme, interface scale, reading view, site zoom). */

/* Compact sidebar on or off, applied at once. Settings and the welcome tour both use it. */
function setCompactSidebar(on) {
  S.sidebar_compact = on;
  document.body.classList.toggle(
    "compact",
    on && !document.body.classList.contains("collapsed"),
  );
  send({ cmd: "sidebar_compact", compact: on });
}

function appearancePanel() {
  const theme = segmented(
    [
      ["system", "System", "computer"],
      ["light", "Light", "sun"],
      ["dark", "Dark", "moon"],
    ],
    S.theme,
    setTheme,
    "Theme",
  );
  const compact = switchRow(
    "Compact sidebar",
    "Keep an icon-only sidebar when it is open",
    S.sidebar_compact,
    setCompactSidebar,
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
