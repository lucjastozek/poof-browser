/* ---------- welcome tour: the steps about the browser itself ----------
   Hello, look and feel, and the last step. Each step draws into `page` and sets the forward button
   with tourSetNext. Import, spaces and the default browser are in welcome-setup.js. */

/* A small square tile showing the brand logo for `key` (from BRAND_LOGOS, see brand-logos.js), or
   `fallback` (a letter or an icon) when there is no logo. `extra` is an extra class for the caller's styling. */
function brandTile(key, fallback, extra) {
  const tile = el("span", "tour-tile " + (extra || ""));
  tile.setAttribute("aria-hidden", "true");
  const logo = BRAND_LOGOS[key];
  if (logo) {
    const img = el("img");
    img.src = logo;
    img.alt = "";
    tile.classList.add("logo");
    tile.append(img);
  } else {
    tile.append(fallback);
  }
  return tile;
}

/* The block at the top of a step: a small label, the title and one line of text. */
function tourHead(page, eyebrow, title, lede) {
  const head = el("div", "tour-head-text");
  const heading = el("h2", "tour-title", title);
  heading.tabIndex = -1;
  head.append(el("span", "tour-eyebrow", eyebrow), heading);
  if (lede) head.append(el("p", "tour-lede", lede));
  page.append(head);
}

/* ---- 1. hello ---- */

function drawTourHello(page) {
  page.classList.add("tour-centred");
  page.append(helloScene());
  tourHead(
    page,
    "Welcome",
    "Hi, welcome to poof.",
    "poof keeps your tabs, favorites and spaces in one tidy sidebar. Setting it up takes about a minute, and every step can be skipped.",
  );
  tourSetNext("Let’s set it up", () => tourGo(1));
}

function helloScene() {
  const scene = el("div", "tour-scene tour-scene-hello");
  scene.setAttribute("aria-hidden", "true");
  const tabs = el("div", "tour-tabs");
  tabs.append(
    tourTab("var(--space)"),
    tourTab("var(--red-logo)"),
    tourTab("var(--green1-logo)"),
  );
  const mark = el("div", "mark tour-mark", "poof");
  mark.append(el("i"));
  scene.append(tabs, mark);
  return scene;
}

function tourTab(color) {
  const tab = el("span", "tour-tab");
  tab.style.setProperty("--tab", color);
  tab.append(
    el("span", "tour-tab-dot"),
    el("span", "tour-tab-bar"),
    el("span", "tour-tab-bar short"),
  );
  return tab;
}

/* ---- 2. look and feel ---- */

const TOUR_THEMES = [
  ["system", "System", "computer"],
  ["light", "Light", "sun"],
  ["dark", "Dark", "moon"],
];

function drawTourLook(page) {
  tourHead(
    page,
    "Look & feel",
    "Make it yours",
    "Pick a theme. The sidebar on the left changes as you choose.",
  );
  page.append(
    themeChoice(),
    switchRow(
      "Compact sidebar",
      "Icons only, while the sidebar is open",
      S.sidebar_compact,
      setCompactSidebar,
    ),
    el(
      "p",
      "tour-note",
      "Interface size, high contrast and the reading view are in Settings.",
    ),
  );
  tourSetNext("Continue", () => tourGo(1));
}

/* Three theme cards, each with a little drawing of a window in that theme. */
function themeChoice() {
  const group = el("div", "tour-themes");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Theme");
  const paint = () =>
    [...group.children].forEach((b) => {
      const on = b.dataset.theme === S.theme;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  TOUR_THEMES.forEach(([value, label, icon]) => {
    const b = el("button", "tour-theme");
    b.type = "button";
    b.dataset.theme = value;
    const name = el("span", "tour-theme-name");
    name.append(ic(icon, 15), el("span", null, label));
    b.append(themeArt(value), name);
    b.onclick = () => {
      setTheme(value);
      paint();
    };
    group.append(b);
  });
  paint();
  return group;
}

function themeArt(kind) {
  const art = el("span", "tour-theme-art " + kind);
  art.append(
    el("span", "tour-theme-side"),
    el("span", "tour-theme-line l1"),
    el("span", "tour-theme-line l2"),
    el("span", "tour-theme-line l3"),
  );
  return art;
}

/* ---- 6. ready ---- */

/* Shortcuts shown on the last step. Each chord is read from the user's own bindings. */
const TOUR_TIPS = [
  ["new_tab", "Open a tab. Type to search tabs, history and commands."],
  ["tab_next", "Move to the next tab."],
  ["space_next", "Move to the next space."],
  ["devtools_toggle", "Open developer tools beside the page."],
];
const TOUR_SPARKS = 12;
/* How far the sparks fly from the badge, in pixels, horizontally and vertically (an oval). */
const TOUR_SPARK_REACH_X = 96;
const TOUR_SPARK_REACH_Y = 70;

function drawTourDone(page) {
  page.classList.add("tour-centred");
  page.append(doneScene());
  tourHead(
    page,
    "Ready",
    "You’re all set",
    "poof is ready. A few keys make everyday things quicker:",
  );
  page.append(
    tourTips(),
    el(
      "p",
      "tour-note",
      "You can run this tour again from the command list in a new tab.",
    ),
  );
  tourSetNext("Start browsing", () => closeView());
}

function doneScene() {
  const scene = el("div", "tour-scene tour-scene-done");
  scene.setAttribute("aria-hidden", "true");
  const burst = el("div", "tour-burst");
  for (let n = 0; n < TOUR_SPARKS; n++) {
    const spark = el("span", "tour-spark c" + (n % 6));
    const angle = (n / TOUR_SPARKS) * 2 * Math.PI;
    spark.style.setProperty(
      "--x",
      Math.round(Math.cos(angle) * TOUR_SPARK_REACH_X) + "px",
    );
    spark.style.setProperty(
      "--y",
      Math.round(Math.sin(angle) * TOUR_SPARK_REACH_Y) + "px",
    );
    burst.append(spark);
  }
  const badge = el("div", "tour-badge");
  badge.append(ic("check", 28));
  scene.append(burst, badge);
  return scene;
}

function tourTips() {
  const list = el("div", "tour-tips");
  TOUR_TIPS.forEach(([id, text]) => {
    const chord = tourChord(id);
    if (!chord) return;
    const row = el("div", "tour-tip");
    const keys = el("span", "tour-keys");
    keys.append(chordNode(chord));
    row.append(keys, el("span", null, text));
    list.append(row);
  });
  return list;
}

/* The chord the user has for an action, or "" if they removed it. */
function tourChord(id) {
  const item = (S.shortcuts || []).find((x) => x.id === id);
  return item ? item.chord : "";
}
