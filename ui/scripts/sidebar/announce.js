/* Screen-reader announcements: a polite live region, and what changed between two states. */
const srLive = el("div", "sr-only");
srLive.id = "sr-live";
srLive.setAttribute("aria-live", "polite");
srLive.setAttribute("aria-atomic", "true");
document.body.append(srLive);
let announceLast = "",
  announceTimer = 0;
window.__announce = (msg) => {
  if (!msg) return;
  clearTimeout(announceTimer);
  // Repeating the same text would not be read again, so alternate an invisible suffix.
  srLive.textContent = msg === announceLast ? msg + "\u00a0" : msg;
  announceLast = srLive.textContent;
  announceTimer = setTimeout(() => {
    srLive.textContent = "";
    announceLast = "";
  }, 6000);
};

const flatTabs = (st) => {
  const m = new Map();
  st.favorites.forEach((t) => m.set(t.id, ["fav", t]));
  st.pinned.forEach((t) => m.set(t.id, ["pin", t]));
  st.tabs.forEach((t) => m.set(t.id, ["tab", t]));
  return m;
};
const folderName = (st, id) =>
  (st.folders || []).find((f) => f.id === id)?.name || "folder";

function kindChangeText(from, to, t) {
  if (to === "pin") return "Pinned " + tabName(t);
  if (to === "fav") return tabName(t) + " added to favorites";
  if (from === "pin") return "Unpinned " + tabName(t);
  return tabName(t) + " removed from favorites";
}

function tabChangeText(old, kind, t, b) {
  if (old[0] !== kind) return kindChangeText(old[0], kind, t);
  if ((old[1].folder_id || null) !== (t.folder_id || null))
    return t.folder_id
      ? "Moved " + tabName(t) + " to " + folderName(b, t.folder_id)
      : "Moved " + tabName(t) + " out of folder";
  if (old[1].loaded && t.loaded === false) return tabName(t) + " is asleep";
  return null;
}

function announceChanges(a, b) {
  if (Date.now() < (window.__quietUntil || 0)) return; // an undo toast already said it
  if (a.current !== b.current) {
    const sp = b.spaces.find((x) => x.id === b.current);
    const n = b.pinned.length + b.tabs.length;
    return window.__announce(
      "Space " + (sp ? sp.name : "") + ", " + n + (n === 1 ? " tab" : " tabs"),
    );
  }
  const before = flatTabs(a),
    after = flatTabs(b);
  const said = [];
  const gone = [...before.keys()].filter((id) => !after.has(id));
  const born = [...after.keys()].filter((id) => !before.has(id));
  if (gone.length === 1) said.push("Closed " + tabName(before.get(gone[0])[1]));
  else if (gone.length > 1) said.push("Closed " + gone.length + " tabs");
  if (born.length === 1 && !gone.length)
    said.push("Opened " + tabName(after.get(born[0])[1]));
  for (const [id, [kind, t]] of after) {
    const old = before.get(id);
    const text = old && tabChangeText(old, kind, t, b);
    if (text) said.push(text);
  }
  if (said.length) window.__announce(said.slice(0, 2).join(". "));
}
