/* Live folders show the links of a feed or a GitHub search, kept fresh by the browser. */
/* "5 min ago" for a Unix time in seconds. */
function liveAgo(secs) {
  const minutes = Math.floor((Date.now() / 1000 - secs) / 60);
  if (minutes < 1) return "just now";
  if (minutes < 60) return minutes + " min ago";
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? hours + " h ago" : Math.floor(hours / 24) + " d ago";
}
function liveStatus(live) {
  const what = live.source.kind === "github" ? "GitHub search" : "Feed";
  if (live.error) return what + " · " + live.error;
  return (
    what +
    (live.checked_at ? " · updated " + liveAgo(live.checked_at) : " · loading")
  );
}
/* A link of a live folder. Its full address is in the tooltip so the destination is visible
   before it is opened; opening always makes a new tab. */
function liveRow(item) {
  const r = el("div", "live-item");
  r.tabIndex = 0;
  r.setAttribute("role", "link");
  r.title = item.title + "\n" + item.url;
  const glyph = el("span", "live-glyph");
  glyph.append(ic("link", 13));
  r.append(glyph, el("span", "ttl", item.title));
  const open = () => go({ cmd: "new_tab", input: item.url });
  r.onclick = () => {
    if (!noClick) open();
  };
  r.onauxclick = (e) => {
    if (e.button === 1) open();
  };
  r.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  };
  return r;
}
function liveRows(live) {
  const rows = live.items.map(liveRow);
  const note = live.error
    ? live.error
    : live.items.length
      ? ""
      : live.checked_at
        ? "Nothing here right now"
        : "Loading…";
  if (note)
    rows.push(el("div", "live-note" + (live.error ? " error" : ""), note));
  return rows;
}
function liveActions(folder) {
  return [
    ib("refresh-2", "Refresh now", () => {
      window.__toast("Refreshing " + folder.name + "…");
      send({ cmd: "refresh_live_folder", id: folder.id });
    }),
    ib("pencil", "Edit live folder", () => openView("livefolder:" + folder.id)),
  ];
}
