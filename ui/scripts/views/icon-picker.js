/* The space icon chooser: two tabs, MingCute icons and emoji. Each tab is divided into thematic
   sections (MingCute's own categories, and the emoji groups), and both are searched by name: an
   emoji's name and its search tags, an icon's name and its section. Only the sections on screen are
   drawn, so the whole sets open quickly. A choice is "<icon name>" or "emoji:<text>". */

/* The side of one tile in the grid, in CSS pixels; a section's empty grid is sized from it. */
const ICON_CELL = 40;

/* A packed JSON value (gzip, then base64) unpacked in the browser; the data files say how to pack it. */
async function unpackJson(packed) {
  const bin = Uint8Array.from(atob(packed), (ch) => ch.charCodeAt(0));
  const stream = new Blob([bin])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

/* Unpacked once, the first time each tab opens: the icon sections, and the emoji groups and entries. */
let iconCategories = null; /* [[key, title, [names]]] */
let iconCategoriesLoading = null;
function loadIconCategories() {
  if (iconCategories) return Promise.resolve(iconCategories);
  if (!iconCategoriesLoading)
    iconCategoriesLoading = unpackJson(ICON_CATEGORIES_PACKED)
      .then((value) => (iconCategories = value))
      .catch((error) => {
        iconCategoriesLoading = null;
        throw error;
      });
  return iconCategoriesLoading;
}
let emojiSets = null;
let emojiLoading = null;
let emojiNames = null; /* "emoji:<text>" -> name, once unpacked */
function loadEmojiSets() {
  if (emojiSets) return Promise.resolve(emojiSets);
  if (!emojiLoading)
    emojiLoading = unpackJson(EMOJI_PACKED)
      .then((value) => {
        emojiSets = value;
        emojiNames = new Map();
        for (const [char, name] of emojiSets.emoji)
          emojiNames.set("emoji:" + char, name);
        return emojiSets;
      })
      .catch((error) => {
        emojiLoading = null;
        throw error;
      });
  return emojiLoading;
}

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

  /* The sections of a tab, as {title, items: [{value, name, hay}]}. `hay` is what search reads. */
  let iconBase = [null, null];
  const iconSections = () => {
    const k = filled ? 1 : 0;
    if (!iconBase[k]) {
      iconBase[k] = iconCategories.map(([, title, names]) => ({
        title,
        items: names.map((n) => {
          const name = n.replace(/-/g, " ");
          return {
            value: filled ? n + "-fill" : n,
            name,
            hay: (name + " " + title).toLowerCase(),
          };
        }),
      }));
    }
    return iconBase[k];
  };
  const emojiSections = () =>
    emojiSets.groups.map(([, title], g) => ({
      title,
      items: emojiSets.emoji
        .filter((e) => e[2] === g)
        .map(([char, name, , tags]) => ({
          value: "emoji:" + char,
          name,
          hay: (name + " " + tags).toLowerCase(),
        })),
    }));

  /* Keeps the sections that have something matching every word typed. A name that is exactly what
     was typed goes in a section of its own at the top, whichever section it belongs to. */
  const matching = (sections) => {
    const text = query.trim().toLowerCase();
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length) return sections.filter((s) => s.items.length);
    const rank = (it) => {
      const name = it.name.toLowerCase();
      return name === text ? 0 : name.includes(text) ? 1 : 2;
    };
    const out = [];
    const exact = [];
    for (const s of sections) {
      const hits = s.items.filter((it) =>
        words.every((w) => it.hay.includes(w)),
      );
      for (const it of hits) if (rank(it) === 0) exact.push(it);
      hits.sort((a, b) => rank(a) - rank(b));
      if (hits.length) out.push({ title: s.title, items: hits });
    }
    if (exact.length) out.unshift({ title: "Best match", items: exact });
    return out;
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
    const sections = matching(
      tab === "emoji" ? emojiSections() : iconSections(),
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
