/* The idle tab the user just picked, until its page is awake (set on the click, cleared by the next state). */
let pendingWake = null;

/* The tab with this id in a state (favourites, pinned or loose tabs), or null. */
function rowOf(s, id) {
  return (
    [...(s.favorites || []), ...(s.pinned || []), ...(s.tabs || [])].find(
      (t) => t.id === id,
    ) || null
  );
}

/* Marks a tab the user keeps awake (Keep awake in the tab menu). */
function awakeMark() {
  const m = el("span", "awake-mark");
  m.title = "Kept awake: not put to sleep automatically";
  m.setAttribute("role", "img");
  m.setAttribute("aria-label", "Kept awake");
  m.append(ic("eye", 12));
  return m;
}

function unloadBtn(fn) {
  const b = ib("close", "Put tab to sleep", fn);
  b.replaceChildren(ic("sleep", 16));
  return b;
}

/* The name of a tab, as the tooltip and the accessible name give it (the compact rail hides the text). */
function tabName(t) {
  return t.title || pretty(t.url) || "New tab";
}

function row(t, kind) {
  const r = el(
    "div",
    "row" +
      (S.active === t.id ? " on" : "") +
      (t.loaded ? "" : " idle") +
      (t.loading ? " loading" : "") +
      (pendingWake === t.id && !t.loaded ? " waking" : "") +
      (t.dev ? " dev" : "") +
      (S.split && (S.split.a === t.id || S.split.b === t.id) ? " split" : ""),
  );
  r.dataset.id = t.id;
  r.append(icon(t));
  if (t.awake) r.append(awakeMark());
  r.append(el("span", "ttl", tabName(t)));
  r.title = t.dev
    ? tabName(t) + "\nLocal dev server: never auto-slept"
    : tabName(t);
  r.setAttribute("aria-label", tabName(t));
  const a = el("span", "acts");
  a.append(
    ib("star", "Add to favorites", () => send({ cmd: "fav_tab", id: t.id })),
  );
  // A tab that is already asleep has nothing to put to sleep.
  if (t.loaded)
    a.append(unloadBtn(() => send({ cmd: "unload_tab", id: t.id })));
  a.append(
    ib("close", kind === "tab" ? "Close" : "Reset to pinned page", () =>
      window.__closeTab(t.id),
    ),
  );
  r.append(a);
  r.onclick = (e) => {
    if (noClick || e.target.closest(".row-rename")) return;
    // An idle tab takes a moment to wake: it shows that from here, not from when its page is up.
    if (!t.loaded) {
      pendingWake = t.id;
      r.classList.add("waking");
    }
    go({ cmd: "select_tab", id: t.id });
  };
  r.onauxclick = (e) => {
    if (e.button === 1) window.__closeTab(t.id);
  };
  r.oncontextmenu = (e) => {
    if (!e.target.closest(".row-rename")) showRowMenu(e, t);
  };
  r.onpointerdown = (e) => watchDrag(e, r, t, kind);
  return r;
}
