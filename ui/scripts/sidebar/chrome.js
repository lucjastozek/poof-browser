/* Collapsing is immediate: the page is a native window that draws above the sidebar and cannot slide
   away with CSS. Expanding springs the sidebar in with a little bounce after the page view snaps. */
function renderCollapseButton(isCollapsed) {
  collapseBtn.title = isCollapsed ? "Expand sidebar" : "Collapse sidebar";
  collapseBtn.setAttribute("aria-label", collapseBtn.title);
  collapseBtn.replaceChildren(
    ic(isCollapsed ? "sidebar-left-open" : "sidebar-left-close"),
  );
}
function setSidebarCollapsed(collapsed, animateIn) {
  document.body.classList.toggle("collapsed", collapsed);
  renderCollapseButton(collapsed);
  send({ cmd: "sidebar_collapsed", collapsed });
  if (!collapsed && animateIn && !reduceMotion.matches) {
    const side = $("side");
    spring({
      ...BOUNCE,
      from: -56,
      to: 0,
      eps: 0.2,
      onUpdate: (x) => (side.style.transform = x ? `translateX(${x}px)` : ""),
    });
  }
}
const collapseBtn = ib("sidebar-left-close", "Collapse sidebar", () =>
  setSidebarCollapsed(!document.body.classList.contains("collapsed"), true),
);
$("topNav").append(collapseBtn);

const pageNavButtons = {
  back: ib("arrow-left", "Back", () => send({ cmd: "back" })),
  forward: ib("arrow-right", "Forward", () => send({ cmd: "forward" })),
  reload: ib("refresh-1", "Reload", () => send({ cmd: "reload" })),
};
$("pageNav").append(...Object.values(pageNavButtons));
$("copyLink").append(ic("link", 15));
// Copies text and says so. Shortcut copies come from native code (a page had focus), which
// passes the tab to give focus back to once the clipboard is written.
async function copyLink(value, message, returnTo) {
  try {
    await navigator.clipboard.writeText(value);
  } catch (_) {
    const tmp = el("textarea");
    tmp.value = value;
    tmp.style.position = "fixed";
    tmp.style.opacity = "0";
    document.body.append(tmp);
    tmp.select();
    try {
      document.execCommand("copy");
    } finally {
      tmp.remove();
    }
  }
  window.__toast(message);
  if (returnTo) send({ cmd: "focus_tab", id: returnTo });
}
window.__copyLink = copyLink;
$("copyLink").onclick = () => {
  if (S && S.url) copyLink(S.url, "Link copied");
};
/* The topbar carries the pinned extensions, then one button for everything else on the page (see
   tools-menu.js). Capture, reading view, device mode, developer tools and extensions live in its menu. */
const pinnedExts = el("div", "pinned-exts");
pinnedExts.id = "pinnedExts";
const toolsButton = ib("tool", "Page tools", () =>
  togglePageTools(toolsButton),
);
toolsButton.id = "toolsBtn";
toolsButton.classList.add("tools-btn");
toolsButton.setAttribute("aria-haspopup", "menu");
toolsButton.setAttribute("aria-expanded", "false");
$("pageToolbar").append(pinnedExts, toolsButton);
window.__syncPageControls = (s) => {
  const active = !!s.active;
  // While the page loads, the reload button stops the load.
  const stopping = active && !!s.loading;
  const reload = pageNavButtons.reload;
  reload.title = stopping ? "Stop" : "Reload";
  reload.setAttribute("aria-label", reload.title);
  reload.replaceChildren(ic(stopping ? "stop" : "refresh-1"));
  reload.onclick = (e) => {
    e.stopPropagation();
    send(stopping ? { cmd: "stop_loading" } : { cmd: "reload" });
  };
  Object.values(pageNavButtons).forEach((button) => {
    button.disabled = !active;
  });
  $("copyLink").disabled = !active || !s.url;
};
$("winMin").onclick = () => send({ cmd: "window_minimize" });
$("winMax").onclick = () => send({ cmd: "window_toggle_maximize" });
$("winClose").onclick = () => send({ cmd: "window_close" });
// Any empty part of the topbar drags the window, #window-drag included; a double-click fits it
// to the screen.
watchTitlebar($("titlebar"), {
  onDrag: () => send({ cmd: "window_drag" }),
  onMaximize: () => send({ cmd: "window_toggle_maximize" }),
});
{
  const w = el("span", "ico");
  w.append(ic("add", 15));
  $("newtab").append(w, el("span", "ttl", "New tab"));
  $("newtab").setAttribute("aria-label", "New tab");
}
/* The New tab row and Ctrl+T both open the command palette; if it is open, they focus its search. */
window.__openNewTab = () => {
  if (ov !== "palette") openView("palette");
  else if (window.__focusNewTab) window.__focusNewTab();
};
$("newtab").onclick = () => window.__openNewTab();
