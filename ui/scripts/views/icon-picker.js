/* The space icon chooser: two tabs, MingCute icons and emoji. Each tab is divided into thematic
   sections (MingCute's own categories, and the emoji groups), and both are searched by name: an
   emoji's name and its search tags, an icon's name and its section. Only the sections on screen are
   drawn, so the whole sets open quickly. A choice is "<icon name>" or "emoji:<text>". */

/* The side of one tile in the grid, in CSS pixels; a section's empty grid is sized from it. */
const ICON_CELL = 40;

/* A chooser for the icon of a space. `current` is the chosen value; `pick(value)` runs on a choice.
   Returns { el, select(value), refresh() }: `select` moves the highlight, `refresh` redraws. */
function spaceIconChooser(current, pick) {
  let tab = current && current.startsWith("emoji:") ? "emoji" : "icons";
  let filled = !!current && current.endsWith("-fill");
  let chosen = current || "";
  let query = "";
  let iconsReady = false;

  const root = el("div", "ipick");
  const bar = el("div", "ipick-bar");
  const tabs = el("div", "seg ipick-tabs");
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "Kind of icon");
  const styles = el("div", "seg ipick-style");
  styles.setAttribute("role", "group");
  styles.setAttribute("aria-label", "Icon style");
  const search = el("input", "inp ipick-search");
  search.type = "search";
  search.placeholder = "Search icons and emoji";
  search.setAttribute("aria-label", "Search icons and emoji");
  const body = el("div", "ipick-body");
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "Icons");
  const foot = el("div", "ipick-foot");
  foot.setAttribute("aria-live", "polite");
  bar.append(tabs, styles);
  root.append(bar, search, body, foot);

  const segButton = (label, on, onclick) => {
    const b = el("button", on ? "on" : "", label);
    b.type = "button";
    b.setAttribute("aria-pressed", String(on));
    b.onclick = onclick;
    return b;
  };
  const drawChoices = () => {
    tabs.replaceChildren(
      segButton("Icons", tab === "icons", () => switchTo("icons", filled)),
      segButton("Emoji", tab === "emoji", () => switchTo("emoji", filled)),
    );
    styles.replaceChildren(
      segButton("Outline", !filled, () => switchTo(tab, false)),
      segButton("Filled", filled, () => switchTo(tab, true)),
    );
    styles.hidden = tab !== "icons";
  };
  const switchTo = (next, fill) => {
    tab = next;
    filled = fill;
    drawChoices();
    render();
  };

  /* Sections are drawn when they scroll near the view; until then they are an estimated height. */
  const drawn = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        drawn.unobserve(entry.target);
        fill(entry.target);
      }
    },
    { root: body, rootMargin: "320px 0px" },
  );

  const tile = (it) => {
    const b = el("button", "ipick-tile");
    b.type = "button";
    b.dataset.value = it.value;
    b.setAttribute("aria-label", it.name);
    b.setAttribute("aria-pressed", String(it.value === chosen));
    if (it.value === chosen) b.classList.add("on");
    b.append(sic(it.value, 22));
    // Names show on hover and focus: the tile itself is only the picture.
    b.onpointerenter = () => (foot.textContent = it.name);
    b.onfocus = () => (foot.textContent = it.name);
    b.onclick = () => choose(it);
    return b;
  };
  const fill = (grid) => {
    const items = grid._items || [];
    grid._items = null;
    grid.style.minHeight = "";
    grid.replaceChildren(
      ...items.filter((it) => tab === "emoji" || ICONS[it.value]).map(tile),
    );
  };
  const markChosen = () => {
    body.querySelectorAll(".ipick-tile").forEach((b) => {
      const on = b.dataset.value === chosen;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  };
  const choose = (it) => {
    chosen = it.value;
    markChosen();
    foot.textContent = it.name;
    pick(chosen);
  };

  const note = (text) => el("p", "ipick-note", text);
  const section = (s) => {
    const block = el("section", "ipick-sec");
    const head = el("h3", "ipick-h");
    head.append(
      el("span", null, s.title),
      el("span", "ipick-n", String(s.items.length)),
    );
    const grid = el("div", "ipick-grid");
    grid._items = s.items;
    const cols = Math.max(1, Math.floor((body.clientWidth - 16) / ICON_CELL));
    grid.style.minHeight = Math.ceil(s.items.length / cols) * ICON_CELL + "px";
    block.append(head, grid);
    drawn.observe(grid);
    return block;
  };

  function render() {
    drawn.disconnect();
    body.replaceChildren();
    if (tab === "emoji" && !emojiSets) {
      body.append(note("Loading emoji…"));
      loadEmojiSets().then(render, () =>
        body.replaceChildren(note("Emoji could not be loaded.")),
      );
      return;
    }
    if (tab === "icons" && !(iconsReady && iconCategories)) {
      body.append(note("Loading icons…"));
      Promise.all([window.__loadSpaceIcons(), loadIconCategories()]).then(
        () => {
          iconsReady = true;
          render();
        },
      );
      return;
    }
    const sections = matchSections(
      tab === "emoji" ? emojiSections() : iconSections(filled),
      query,
    );
    if (!sections.length) {
      body.append(
        note(
          query
            ? "Nothing matches “" + query.trim() + "”."
            : "Nothing here yet.",
        ),
      );
      return;
    }
    body.append(...sections.map(section));
    body.scrollTop = 0;
  }

  search.oninput = () => {
    query = search.value;
    render();
  };
  // Keeps the footer in step with the choice made elsewhere (the editor's preview, or a later reopen).
  const nameOf = (value) =>
    value.startsWith("emoji:")
      ? (emojiNames && emojiNames.get(value)) || ""
      : value.replace(/-/g, " ");
  const select = (value) => {
    chosen = value || "";
    markChosen();
    foot.textContent = nameOf(chosen);
  };

  drawChoices();
  // The first draw waits until the dialog is on screen, so the grids know how wide they are.
  requestAnimationFrame(render);
  return { el: root, select, refresh: render };
}
