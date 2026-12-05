/* ---------- welcome tour: the search engine for the address bar ----------
   The same command as Settings > General (set_search_engine), so the choice is the one Settings shows. */

/* Puts the example sentence for the chosen engine into `p`. */
function searchPreview(p, name) {
  p.replaceChildren(
    document.createTextNode("A search for “weather tomorrow” goes to "),
    el("b", null, name || "your engine"),
    document.createTextNode("."),
  );
}

function drawTourSearch(page) {
  tourHead(
    page,
    "Search",
    "How do you search?",
    "Type something that is not an address in the address bar, and poof searches with the engine you pick here. You can change it later in Settings.",
  );
  const preview = el("p", "tour-note tour-search-preview");
  page.append(engineGrid(S.search_engines || [], preview), preview);
  tourSetNext("Continue", () => tourGo(1));
}

/* One card per engine. The chosen one is marked, and the sentence under the grid names it. */
function engineGrid(engines, preview) {
  const grid = el("div", "tour-engines");
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "Search engine");
  const nameOf = (id) => (engines.find((e) => e.id === id) || {}).name;
  const paint = () =>
    [...grid.children].forEach((b) => {
      const on = b.dataset.engine === S.search_engine;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  engines.forEach(({ id, name }) => {
    const b = el("button", "tour-engine");
    b.type = "button";
    b.dataset.engine = id;
    const tile = brandTile(id, ic("search", 16), "engine");
    const tick = el("span", "tour-engine-tick");
    tick.setAttribute("aria-hidden", "true");
    tick.append(ic("check", 12));
    b.append(tile, el("span", "tour-engine-name", name), tick);
    b.onclick = () => {
      S.search_engine = id;
      send({ cmd: "set_search_engine", id });
      paint();
      searchPreview(preview, name);
    };
    grid.append(b);
  });
  paint();
  searchPreview(preview, nameOf(S.search_engine));
  return grid;
}
