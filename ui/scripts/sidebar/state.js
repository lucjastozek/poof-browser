// One favorite tile; also used by the swipe carousel to draw other spaces.
function favTile(s, t) {
  const d = el(
    "div",
    "tile" + (s.active === t.id ? " on" : "") + (t.loaded ? "" : " idle"),
  );
  d.dataset.id = t.id;
  d.title = (t.title || t.url) + "\nRight-click to remove";
  d.append(icon(t));
  d.onclick = () => {
    if (noClick) return;
    if (!t.loaded) {
      pendingWake = t.id;
    }
    go({ cmd: "select_tab", id: t.id });
  };
  d.onpointerdown = (e) => watchDrag(e, d, t, "fav");
  d.oncontextmenu = (e) => {
    e.preventDefault();
    send({ cmd: "unfav_tab", id: t.id });
  };
  return d;
}

function applyBodyState(s) {
  document.documentElement.dataset.contrast = s.high_contrast ? "high" : "normal";
  document.body.classList.toggle("has-page", !!s.active || !!s.switching);
  document.body.classList.toggle("collapsed", !!s.sidebar_collapsed);
  document.body.classList.toggle("peek", !!s.sidebar_peek && !!s.sidebar_collapsed);
  document.body.classList.toggle("compact", !!s.sidebar_compact && !s.sidebar_collapsed);
}

function spaceHeaderParts(sp) {
  const chipi = el("span", "chipi");
  chipi.append(sic(sp.icon, 15));
  const pen = el("span", "pen");
  pen.append(ic("pencil", 14));
  return [chipi, el("b", null, sp.name), pen];
}

function renderSpaceHeader(sp) {
  $("hdr").title = "Edit space";
  $("hdr").replaceChildren(...spaceHeaderParts(sp));
}

function renderSpaceDots(s) {
  const dots = s.spaces.map((x) => {
    const b = el("button", "sp" + (x.id === s.current ? " on" : ""));
    b.append(sic(x.icon, 17));
    const pn = (s.profiles.find((p) => p.id === x.profile_id) || {}).name || "";
    b.title = x.name + (pn ? " · " + pn : "");
    b.setAttribute("aria-label", x.name);
    b.dataset.id = x.id;
    b.onclick = () => go({ cmd: "switch_space", id: x.id });
    return b;
  });
  $("dots").replaceChildren(...dots);
}

// A swipe already slid the new space in; the carousel hands over to this real content.
function slidePaneIn(idx) {
  if (prevIdx < 0 || idx === prevIdx || sw) return;
  const pane = $("pane");
  pane.classList.remove("l", "r");
  void pane.offsetWidth;
  pane.classList.add(idx > prevIdx ? "l" : "r");
}

window.__setState = (s) => {
  // An open tab-name field, like a drag, must not lose its row to a redraw.
  if (drag || renaming) {
    pending = s;
    return;
  }
  // The native side already drops identical states, so nothing is compared here.
  S = s;
  if (window.__syncPageControls) window.__syncPageControls(s);
  if (pendingWake) {
    const woke = rowOf(s, pendingWake);
    if (!woke || woke.loaded) pendingWake = null;
  }
  if (Number.isFinite(s.sidebar_width) && !resizingSidebar) {
    sidebarWidth = Math.max(180, Math.min(480, s.sidebar_width));
    document.documentElement.style.setProperty("--sidebar-width", `${sidebarWidth}px`);
  }
  applyBodyState(s);
  renderCollapseButton(!!s.sidebar_collapsed);
  const idx = s.spaces.findIndex((x) => x.id === s.current),
    sp = s.spaces[idx];
  if (pref !== s.theme) applyMode(s.theme || "system");
  if (!ov || (!ov.startsWith("space") && !tourPreviewing())) applyColor(sp.color);
  renderSpaceHeader(sp);
  $("favs").replaceChildren(...s.favorites.map((t) => favTile(s, t)));
  $("favs").classList.toggle("empty", !s.favorites.length);
  $("pinned").replaceChildren(...folderArea(s, true));
  $("tabs").replaceChildren(...folderArea(s, false));
  clearTabsBtn.hidden = !s.tabs.some((t) => !t.folder_id);
  renderSpaceDots(s);
  slidePaneIn(idx);
  prevIdx = idx;
  syncUrl();
  ensureSpaceIcons(s);
  if (sw) swipeOnState();
  if (s.welcome && !ov && !tourStarted) startTour();
  else if (!s.active && !ov && !s.switching) showEmptyStage();
  if (window.__tourSync) window.__tourSync();
};
