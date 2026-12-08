/* settings: the Appearance tab (theme, interface size, reading view, site zoom). */

/* Compact sidebar on or off, applied at once. Settings and the welcome tour both use it. */
function setCompactSidebar(on) {
  S.sidebar_compact = on;
  document.body.classList.toggle(
    "compact",
    on && !document.body.classList.contains("collapsed"),
  );
  send({ cmd: "sidebar_compact", compact: on });
}

/* One half of a theme picture: a bar, two lines of "text". The colours are the palette's own
   light and dark, so each half shows its mode whichever mode the browser is in. */
function themeHalf(kind) {
  const half = el("span", "pv-half pv-" + kind);
  half.append(
    el("span", "pv-bar"),
    el("span", "pv-line"),
    el("span", "pv-line short"),
  );
  return half;
}

/* A small picture of a theme choice; "system" shows both halves. */
function themePreview(kind) {
  const picture = el("span", "pv-theme");
  picture.setAttribute("aria-hidden", "true");
  const halves = kind === "system" ? ["light", "dark"] : [kind];
  picture.append(...halves.map(themeHalf));
  return picture;
}

function appearancePanel() {
  const theme = optionCards(
    [
      {
        value: "system",
        title: "System",
        hint: "Follows your computer",
        preview: themePreview("system"),
      },
      {
        value: "light",
        title: "Light",
        hint: "Warm and bright",
        preview: themePreview("light"),
      },
      {
        value: "dark",
        title: "Dark",
        hint: "Easy on the eyes",
        preview: themePreview("dark"),
      },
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
      settingRow("Theme", "Follow the system or pick one", theme, true),
      compact,
      settingRow(
        "Interface size",
        "Scales the sidebar and its text",
        uiScaleControl(),
        true,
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

/* The interface size is an ordered amount, so it is a stepped slider. */
function uiScaleControl() {
  const choices = UI_SCALE_CHOICES.map((p) => [String(p), `${p}%`]);
  return stepSlider(
    choices,
    nearestChoice(choices, S.ui_scale || 100),
    (k) => {
      S.ui_scale = +k;
      send({ cmd: "set_ui_scale", percent: +k });
    },
    "Interface size",
  );
}

/* One reading font as a card that shows it in use. */
function fontPreview(font) {
  return el("span", "pv-aa pv-font-" + font, "Aa");
}

function readingControls() {
  const save = (change) => {
    S.reading = { ...S.reading, ...change };
    send({ cmd: "set_reading_prefs", prefs: S.reading });
  };
  const r = S.reading || { font: "serif", size: 19, spacing: 165, width: 66 };
  const amount = (label, choices, current, key) =>
    stepSlider(
      choices,
      nearestChoice(choices, current),
      (k) => save({ [key]: +k }),
      label,
    );
  const fonts = [
    {
      value: "serif",
      title: "Serif",
      hint: "Like a book",
      preview: fontPreview("serif"),
    },
    {
      value: "sans",
      title: "Sans",
      hint: "Clean and modern",
      preview: fontPreview("sans"),
    },
    {
      value: "mono",
      title: "Mono",
      hint: "Even spacing",
      preview: fontPreview("mono"),
    },
  ];
  return [
    settingRow(
      "Font",
      null,
      optionCards(fonts, r.font, (k) => save({ font: k }), "Reading font"),
      true,
    ),
    settingRow(
      "Text size",
      null,
      amount("Reading text size", READING_SIZES, r.size, "size"),
      true,
    ),
    settingRow(
      "Line spacing",
      null,
      amount("Reading line spacing", READING_SPACING, r.spacing, "spacing"),
      true,
    ),
    settingRow(
      "Column width",
      null,
      amount("Reading column width", READING_WIDTHS, r.width, "width"),
      true,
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
