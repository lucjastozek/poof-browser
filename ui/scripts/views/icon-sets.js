/* The icon and emoji sets for the space icon chooser: unpacked once, the first time each tab opens. */

/* A packed JSON value (gzip, then base64) unpacked in the browser; the data files say how to pack it. */
async function unpackJson(packed) {
  const bin = Uint8Array.from(atob(packed), (ch) => ch.charCodeAt(0));
  const stream = new Blob([bin])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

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

/* The sections of a tab, as {title, items: [{value, name, hay}]}. `hay` is what search reads. */
const iconSectionCache = [null, null];
function iconSections(filled) {
  const k = filled ? 1 : 0;
  if (!iconSectionCache[k]) {
    iconSectionCache[k] = iconCategories.map(([, title, names]) => ({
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
  return iconSectionCache[k];
}

function emojiSections() {
  return emojiSets.groups.map(([, title], g) => ({
    title,
    items: emojiSets.emoji
      .filter((e) => e[2] === g)
      .map(([char, name, , tags]) => ({
        value: "emoji:" + char,
        name,
        hay: (name + " " + tags).toLowerCase(),
      })),
  }));
}

/* Keeps the sections that have something matching every word typed. A name that is exactly what
   was typed goes in a section of its own at the top, whichever section it belongs to. */
function matchSections(sections, query) {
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
    const hits = s.items.filter((it) => words.every((w) => it.hay.includes(w)));
    for (const it of hits) if (rank(it) === 0) exact.push(it);
    hits.sort((a, b) => rank(a) - rank(b));
    if (hits.length) out.push({ title: s.title, items: hits });
  }
  if (exact.length) out.unshift({ title: "Best match", items: exact });
  return out;
}
