/* The page tools menu as a native popover view (ui/scripts/popover/tools-page.js runs that view). This file
   keeps its state and closes it on a press in the sidebar, Escape, a click in the page, or the button again. */

let toolsPopoverOpen = false; // the menu is open, as the native view or as the float menu
let toolsRows = []; // the open menu's rows; a pick is reported by the position of its row
let toolsMenuAnchor = null; // the tools button, which the menu lines up with

/* XMLSerializer, not outerHTML: the view parses the icon as XML, and outerHTML would drop the SVG namespace. */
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

/* The menu is gone, closed here or by the browser. */
function forgetToolsPopover() {
  setToolsExpanded(false);
  toolsMenuAnchor = null;
  toolsRows = [];
  toolsPopoverOpen = false;
}
window.__toolsPopoverClosed = forgetToolsPopover;

/* The browser has already closed the view, so only the picked row runs. */
window.__toolsPick = (index) => {
  const row = toolsRows[index];
  forgetToolsPopover();
  if (row && typeof row === "object" && !row.disabled) row.run();
};

/* The browser could not show the view: the same rows open in the float menu instead. */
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

// The tools button's own click toggles the menu, so it is not a dismissing press.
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
