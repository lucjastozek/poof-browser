/* What the command palette finds for a query: tabs, bookmarks, visited and popular sites, history, and the
   commands from palette-commands.js. An item is { group, t (title), sub, run } plus `ic` (an icon name) or
   `fav` (drawn with its favicon). command-palette.js ranks and draws them. */

const looksUrl = (q) =>
  /^https?:\/\//i.test(q) ||
  /^localhost/.test(q) ||
  /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(q);

/* Every search word must appear; earlier and prefix matches rank higher. */
function rank(text, words) {
  const low = text.toLowerCase();
  let score = 0;
  for (const w of words) {
    const at = low.indexOf(w);
    if (at < 0) return -1;
    score += at === 0 ? 0 : at < 12 ? 1 : 2;
  }
  return score;
}
function pick(list, textOf, words, max) {
  return list
    .map((x, i) => [rank(textOf(x), words), i, x])
    .filter((r) => r[0] >= 0)
    .sort((p, q) => p[0] - q[0] || p[1] - q[1])
    .slice(0, max)
    .map((r) => r[2]);
}

/* The address without its scheme and trailing slash, for the second line of a row. */
const shortUrl = (url) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

function tabItem(t, group) {
  return {
    group,
    fav: t,
    t: t.title || pretty(t.url),
    sub: shortUrl(t.url),
    run: () => go({ cmd: "select_tab", id: t.id }),
  };
}

/* The host of a URL without "www.", or "" when it does not parse. */
function bareHost(url) {
  try {
    return new URL(url).host.toLowerCase().replace(/^www\./, "");
  } catch (_) {
    return "";
  }
}

/* Popular sites (popular-sites.js) the text starts or continues; a site's own name ranks first. Sites the
   user already has are skipped. Needs two characters, so one letter does not list the whole list. */
function popularItems(text, skipHosts) {
  const typed = text
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "");
  if (typed.length < 2 || /\s/.test(typed)) return [];
  const hits = [];
  POPULAR_SITES.forEach((domain, rank) => {
    if (skipHosts.has(domain)) return;
    const name = domain.split(".")[0];
    let tier = -1;
    if (name.startsWith(typed)) tier = 0;
    else if (domain.startsWith(typed)) tier = 1;
    else if (domain.includes(typed)) tier = 2;
    if (tier >= 0) hits.push({ tier, rank, domain });
  });
  hits.sort((a, b) => a.tier - b.tier || a.rank - b.rank);
  return hits.slice(0, 5).map((h) => ({
    group: "Popular sites",
    fav: { url: "https://" + h.domain + "/", favicon: null },
    t: h.domain,
    sub: "",
    run: () => go({ cmd: "new_tab", input: "https://" + h.domain + "/" }),
  }));
}

/* The first row: open the text as an address, or search for it. */
function goToItem(txt) {
  const looks = looksUrl(txt);
  return {
    group: "Go to",
    ic: looks ? "external-link" : "search",
    t: looks ? "Go to " + txt : "Search for “" + txt + "”",
    sub: "",
    run: () => go({ cmd: "new_tab", input: txt }),
  };
}

/* History rows the other groups did not already list (by address). */
function historyItems(historyRows, seen, words) {
  const fresh = historyRows.filter((h) => !seen.has(h.url));
  return pick(fresh, (h) => (h.title || "") + " " + h.url, words, 5).map(
    (h) => ({
      group: "History",
      fav: h,
      t: h.title || pretty(h.url),
      sub: shortUrl(h.url),
      run: () => go({ cmd: "new_tab", input: h.url }),
    }),
  );
}

/* Everything the query matches: the browser's own pages first, then the sites the user visited, then
   popular sites, then history. Nothing is offered before the user types. A leading ">" limits the list
   to commands. */
function searchItems(txt, historyRows) {
  const only = txt.startsWith(">");
  const term = (only ? txt.slice(1) : txt).trim();
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  if (only) return pick(paletteCommands(), (c) => c.kw, words, 12);
  const items = [goToItem(txt)];
  const seen = new Set();
  const text = (t) => (t.title || "") + " " + t.url;
  pick(S.tabs, text, words, 4).forEach((t) => {
    seen.add(t.url);
    items.push(tabItem(t, "Tabs"));
  });
  pick([...S.favorites, ...S.pinned], text, words, 4).forEach((t) => {
    seen.add(t.url);
    items.push(tabItem(t, "Bookmarks"));
  });
  pick(paletteCommands(), (c) => c.kw, words, 4).forEach((c) => items.push(c));
  pick(S.suggestions, (x) => x.label + " " + x.url, words, 3).forEach((x) => {
    seen.add(x.url);
    items.push({
      group: "Visited sites",
      fav: x,
      t: x.label,
      sub: shortUrl(x.url),
      run: () => go({ cmd: "new_tab", input: x.url }),
    });
  });
  const known = new Set(
    [...S.tabs, ...S.suggestions, ...S.favorites, ...S.pinned].map((t) =>
      bareHost(t.url),
    ),
  );
  items.push(...popularItems(txt, known));
  items.push(...historyItems(historyRows, seen, words));
  return items;
}
