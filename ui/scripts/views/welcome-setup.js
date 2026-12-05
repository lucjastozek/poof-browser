/* ---------- welcome tour: bring things over, make a space, make poof the default ---------- */

/* ---- 3. import ---- */

function drawTourImport(page) {
  tourHead(
    page,
    "Import",
    "Bring your things along",
    "Already use another browser? Copy over what you need. Nothing you have in poof is replaced, and you can skip this.",
  );
  const cards = el("div", "tour-cards");
  cards.append(
    importCard({
      name: "Arc",
      logo: "arc",
      letter: "A",
      color: "var(--blue1-logo)",
      what: "Spaces, pinned tabs, favorites and saved passwords.",
      hint: "Quit Arc first, so its passwords can be read.",
      cmd: "import_arc",
      choice: () => ({ spaces: true, passwords: true }),
    }),
    importCard({
      name: "Chrome",
      logo: "chrome",
      letter: "C",
      color: "var(--yellow-logo)",
      what: "Saved passwords. Recent Chrome versions keep most of them locked, so some are skipped.",
      hint: "Quit Chrome first.",
      cmd: "import_chrome",
      choice: () => ({}),
    }),
  );
  page.append(cards);
  tourSetNext("Continue", () => tourGo(1));
}

/* One browser to import from: its tile, what it brings, and the button that starts it. */
function importCard(src) {
  const card = el("div", "tour-card");
  const tile = el("span", "tour-tile");
  tile.setAttribute("aria-hidden", "true");
  const logo = BRAND_LOGOS[src.logo];
  if (logo) {
    const img = el("img");
    img.src = logo;
    img.alt = "";
    tile.classList.add("logo");
    tile.append(img);
  } else {
    tile.textContent = src.letter;
    tile.style.setProperty("--tile", src.color);
  }
  const head = el("div", "tour-card-head");
  head.append(tile, el("span", "tour-card-name", src.name));
  const status = el("div", "note");
  status.setAttribute("role", "status");
  const run = importAction(
    "Import from " + src.name,
    src.cmd,
    src.choice,
    status,
  );
  card.append(
    head,
    el("p", "tour-card-text", src.what),
    el("p", "tour-card-hint", src.hint),
    run,
    status,
  );
  return card;
}

/* ---- 5. default browser ---- */

function drawTourDefault(page) {
  page.append(defaultScene());
  tourHead(
    page,
    "Default browser",
    "Make poof your browser?",
    "Links from email, chat and documents will open here. On Windows, Settings asks you to confirm the change.",
  );
  const title = el("b", null, DEFAULT_BROWSER_TEXT.checking[0]);
  const hint = el("small", null, DEFAULT_BROWSER_TEXT.checking[1]);
  const text = el("div", "tour-status-text");
  text.append(title, hint);
  const make = btn("tour-make", "Make poof default", () => {
    make.disabled = true;
    send({ cmd: "set_default_browser" });
  });
  make.hidden = true;
  const status = el("div", "tour-status");
  status.append(text, make);
  page.append(status);
  tourSetNext("Maybe later", () => tourGo(1));
  watchDefaultBrowser(
    (answer) => {
      if (!page.isConnected) return;
      const view = describeDefaultBrowser(answer);
      title.textContent = view.text[0];
      hint.textContent = view.text[1];
      make.hidden = !view.canMakeDefault;
      make.disabled = false;
      tourSetNext(view.isDefault ? "Continue" : "Maybe later", () => tourGo(1));
    },
    () => page.isConnected,
  );
}

function defaultScene() {
  const scene = el("div", "tour-scene tour-scene-default");
  scene.setAttribute("aria-hidden", "true");
  const link = el("span", "tour-link");
  link.append(ic("link", 14), el("span", null, "example.com/invite"));
  const arrow = el("span", "tour-arrow");
  arrow.append(ic("arrow-right", 18));
  const app = el("span", "tour-app", "poof");
  scene.append(link, arrow, app);
  return scene;
}
