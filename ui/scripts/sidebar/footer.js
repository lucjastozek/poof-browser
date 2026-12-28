const settingsButton = ib("settings-3", "Settings", () => openView("settings"));
const spaces = el("div");
spaces.id = "dots";
const newSpaceButton = ib("add", "New space", () => openView("space:add"));
$("foot").append(settingsButton, spaces, newSpaceButton);
const clearTabsBtn = el("button", "clear-tabs", "Clear");
clearTabsBtn.type = "button";
clearTabsBtn.title = "Close all unpinned tabs";
clearTabsBtn.onpointerdown = (e) => e.stopPropagation();
clearTabsBtn.onclick = (e) => {
  e.stopPropagation();
  window.__clearTabs();
};
$("line").append(clearTabsBtn);
$("hdr").onclick = () => openView("space:edit");
