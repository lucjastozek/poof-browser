/* ---------- welcome tour: make a space ---------- */

const TOUR_SPACE_ICONS = [
  "briefcase",
  "house",
  "code",
  "book-2",
  "palette",
  "music",
  "game-1",
  "rocket",
];
/* The space made on this step, or null. Set by createSpace, cleared by "Make another". */
let tourMadeSpace = null;
/* A swatch the user is trying: its colour is shown instead of the current space's. */
let tourPreviewColor = null;

/* True while a colour preview holds the accent. sidebar/state.js checks it on every state push. */
function tourPreviewing() {
  return ov === "welcome" && tourPreviewColor !== null;
}

function drawTourSpaces(page) {
  page.append(spacesScene());
  tourHead(
    page,
    "Spaces",
    "Keep things in their rooms",
    "A space is its own set of tabs, with a colour and an icon. Switch between them with the dots at the bottom of the sidebar.",
  );
  if (tourMadeSpace) {
    page.append(madeSpaceCard());
    tourSetNext("Continue", () => tourGo(1));
  } else {
    page.append(spaceForm());
  }
}

function spacesScene() {
  const scene = el("div", "tour-scene tour-scene-spaces");
  scene.setAttribute("aria-hidden", "true");
  const rooms = [
    ["house", "var(--blue1-logo)"],
    ["briefcase", "var(--orange-logo)"],
    ["palette", "var(--purple2-logo)"],
  ];
  rooms.forEach(([icon, color]) => {
    const room = el("span", "tour-room");
    room.style.setProperty("--tile", color);
    room.append(sic(icon, 22));
    scene.append(room);
  });
  return scene;
}

/* Colours no space uses yet come first. Six are offered. */
function spaceColorChoices() {
  const used = new Set(S.spaces.map((s) => s.color.toLowerCase()));
  return [
    ...PRESETS.filter((c) => !used.has(c)),
    ...PRESETS.filter((c) => used.has(c)),
  ].slice(0, 6);
}

/* The new-space form. Creating a space switches to it, so the tour's colour follows the space. */
function spaceForm() {
  const colors = spaceColorChoices();
  const draft = {
    name: "",
    color: colors[0],
    icon: TOUR_SPACE_ICONS[0],
    separate: false,
  };
  const form = el("div", "tour-form");
  const input = el("input", "inp");
  input.placeholder = "Name it, like Work";
  input.maxLength = 40;
  input.setAttribute("aria-label", "Space name");
  const createSpace = () => submitSpace(draft);
  // Create is the footer's forward button, so it stays in view while the form scrolls.
  const syncCreate = () => (tourNextBtn.disabled = !draft.name.trim());
  tourSetNext("Create space", createSpace);
  tourSetSecondary("Skip for now", () => tourGo(1));
  syncCreate();
  input.oninput = () => {
    draft.name = input.value;
    syncCreate();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") createSpace();
  };
  form.append(
    field("Name", input, suggestedNames(input, syncCreate)),
    field("Colour", colorSwatches(colors, draft)),
    field("Icon", iconPicker(draft)),
    field("Logins", loginChoice(draft)),
  );
  return form;
}

/* Asks the browser to create the space and switches the tour to the "made" view. */
function submitSpace(draft) {
  const name = draft.name.trim();
  if (!name) return;
  const profile = draft.separate ? { new_profile: name } : {};
  send({
    cmd: "add_space",
    name,
    icon: draft.icon,
    color: draft.color,
    ...profile,
  });
  tourMadeSpace = name;
  tourShow(tourIndex, 1);
}

/* Quick names that fill the name field. */
function suggestedNames(input, syncCreate) {
  const row = el("div", "tour-quick");
  ["Work", "Personal", "Projects", "Reading"].forEach((name) => {
    const chip = el("button", "chip", name);
    chip.type = "button";
    chip.onclick = () => {
      input.value = name;
      input.dispatchEvent(new Event("input"));
      input.focus();
      syncCreate();
    };
    row.append(chip);
  });
  return row;
}

function colorSwatches(colors, draft) {
  const row = el("div", "swatches");
  const paint = () =>
    [...row.children].forEach((b, i) =>
      b.classList.toggle("on", colors[i] === draft.color),
    );
  colors.forEach((c) => {
    const b = el("button");
    b.type = "button";
    b.style.background = c;
    b.title = "Colour " + c;
    b.onclick = () => {
      draft.color = c;
      tourPreviewColor = c;
      applyColor(c);
      paint();
    };
    row.append(b);
  });
  paint();
  return row;
}

function iconPicker(draft) {
  const row = el("div", "icons");
  const paint = () =>
    [...row.children].forEach((b) =>
      b.classList.toggle("on", b.getAttribute("aria-label") === draft.icon),
    );
  TOUR_SPACE_ICONS.forEach((name) => {
    const b = el("button");
    b.type = "button";
    b.title = name.replace(/-/g, " ");
    b.setAttribute("aria-label", name);
    b.append(sic(name, 18));
    b.onclick = () => {
      draft.icon = name;
      paint();
    };
    row.append(b);
  });
  paint();
  return row;
}

const LOGIN_HINTS = {
  shared: "Logins, cookies and extensions are shared with your other spaces.",
  separate:
    "This space gets its own profile, with its own logins, cookies and extensions.",
};

function loginChoice(draft) {
  const hint = el("p", "tour-note", LOGIN_HINTS.shared);
  const seg = segmented(
    [
      ["shared", "Share logins"],
      ["separate", "Separate logins"],
    ],
    "shared",
    (value) => {
      draft.separate = value === "separate";
      hint.textContent = LOGIN_HINTS[value];
    },
    "Logins",
  );
  const wrap = el("div", "tour-logins");
  wrap.append(seg, hint);
  return wrap;
}

/* Shown in place of the form once a space exists. */
function madeSpaceCard() {
  const card = el("div", "tour-made");
  const badge = el("span", "tour-badge sm");
  badge.append(ic("check", 16));
  const text = el("div", "tour-made-text");
  text.append(
    el("b", null, `“${tourMadeSpace}” is ready`),
    el(
      "span",
      null,
      "Switch to it with the dots at the bottom of the sidebar. You can rename it or change its colour from the space header.",
    ),
  );
  const again = btn("ghost sm", "Make another", () => {
    tourMadeSpace = null;
    tourShow(tourIndex, 1);
  });
  card.append(badge, text, again);
  return card;
}
