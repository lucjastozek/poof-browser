/* ---------- page tools as a native popover ----------
   The topbar's tools button opens the page tools menu in its own view over the page (the page is never hidden
   or captured for it, so nothing flashes; ui/scripts/popover/tools-page.js is what that view runs). This file
   keeps the state: whether the menu is open, what each row runs, and when it closes: a press in the sidebar, Escape,
   a click in the page (the browser reports that), or the button again. Where the browser cannot show the view, the
   same rows open in the sidebar's float menu instead. */

let toolsPopoverOpen = false; // the menu is open, as the native view or as the float menu
let toolsRows = []; // the open menu's rows; a pick is reported by the position of its row
let toolsMenuAnchor = null; // the tools button, which the menu lines up with

/* The icon as XML for the view, which parses it as XML. outerHTML would drop the SVG namespace and lowercase
   viewBox, and the icon would not draw there; XMLSerializer keeps both. */
function toolIconMarkup(name) {
  return new XMLSerializer().serializeToString(ic(name, 15));
}

function setToolsExpanded(open) {
  if (toolsMenuAnchor)
    toolsMenuAnchor.setAttribute("aria-expanded", String(open));
}

/* The tools button: opens the menu under it, or closes the menu when it is already open. */
function togglePageTools(button) {
  if (toolsPopoverOpen) return closeToolsPopover();
  const rows = pageToolItems(S, chordFor);
  const r = button.getBoundingClientRect();
  toolsRows = rows;
  toolsMenuAnchor = button;
  toolsPopoverOpen = true;
  setToolsExpanded(true);
  send({
    cmd: "tools_popover",
    items: toolRowsForPopover(rows, toolIconMarkup),
    right: r.right,
    bottom: r.bottom,
  });
}

function closeToolsPopover() {
  if (!toolsPopoverOpen) return;
  forgetToolsPopover();
  send({ cmd: "tools_popover_close" });
}

/* The menu is gone, closed here or by the browser: its rows and the button's state go with it. */
function forgetToolsPopover() {
  setToolsExpanded(false);
  toolsMenuAnchor = null;
  toolsRows = [];
  toolsPopoverOpen = false;
}
window.__toolsPopoverClosed = forgetToolsPopover;

/* The view reports that a row was picked. The browser has already closed the view, so only the row runs. */
window.__toolsPick = (index) => {
  const row = toolsRows[index];
  forgetToolsPopover();
  if (row && typeof row === "object" && !row.disabled) row.run();
};

/* The browser could not show the view: the same rows open in the float menu, over the sidebar. */
window.__toolsPopoverFailed = () => {
  const button = toolsMenuAnchor;
  const rows = toolsRows;
  forgetToolsPopover();
  if (button)
    showFloatMenu(button.getBoundingClientRect(), rows, {
      align: "end",
      gap: 6,
      anchor: button,
    });
};

// A press in the sidebar closes the menu, except on the tools button (its own click toggles it).
document.addEventListener(
  "pointerdown",
  (e) => {
    if (
      toolsPopoverOpen &&
      !(e.target.closest && e.target.closest("#toolsBtn"))
    )
      closeToolsPopover();
  },
  true,
);
document.addEventListener("keydown", (e) => {
  if (toolsPopoverOpen && e.key === "Escape") closeToolsPopover();
});
