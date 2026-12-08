/* The page tools menu, drawn in its own native view over the page. The sidebar (views/tools-popover.js) owns the
   rows and what they run; this page shows the rows it was given, reports the one picked, and reports the menu's
   size so the browser can place the view around it. Escape and Tab close it. Runs only in that view. */
(() => {
  const init = window.__toolsInit || { items: [], theme: "system" };
  if (init.space) applyColor(init.space); // the current space's colour, so --chrome and --focus match the sidebar
  const post = (msg) => {
    try {
      window.ipc.postMessage(JSON.stringify(msg));
    } catch (_) {}
  };
  const systemDark = matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme =
    init.theme === "system" ? (systemDark ? "dark" : "light") : init.theme;

  // An icon arrives as the markup the sidebar drew it with. Parsed as SVG only, so nothing else can get in.
  const iconNode = (markup) => {
    if (!markup) return null;
    const root = new DOMParser().parseFromString(
      markup,
      "image/svg+xml",
    ).documentElement;
    return root && root.nodeName.toLowerCase() === "svg"
      ? document.importNode(root, true)
      : null;
  };

  const chipNode = (item) => {
    const chip = document.createElement("span");
    chip.className = "float-menu-chip";
    if (item.tint) chip.style.setProperty("--tint", `var(${item.tint})`);
    const icon = iconNode(item.icon);
    if (icon) chip.append(icon);
    return chip;
  };

  const separatorNode = () => {
    const sep = document.createElement("div");
    sep.className = "float-menu-sep";
    sep.setAttribute("role", "separator");
    return sep;
  };

  // `index` counts separators too: the sidebar looks the row up by the same position.
  const rowNode = (item, index) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "float-menu-item";
    row.setAttribute("role", "menuitem");
    row.style.setProperty("--i", String(index));
    row.disabled = !!item.disabled;
    if (item.icon) row.append(chipNode(item));
    const label = document.createElement("span");
    label.className = "float-menu-label";
    label.textContent = item.label;
    row.append(label);
    if (item.hint) {
      const hint = document.createElement("kbd");
      hint.className = "float-menu-hint";
      hint.textContent = item.hint;
      row.append(hint);
    }
    row.addEventListener("click", () => post({ t: "pick", i: index }));
    return row;
  };

  const menu = document.createElement("div");
  menu.className = "float-menu";
  menu.setAttribute("role", "menu");
  const rows = [];
  init.items.forEach((item, index) => {
    if (item === "-") {
      menu.append(separatorNode());
      return;
    }
    const row = rowNode(item, index);
    rows.push(row);
    menu.append(row);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      post({ t: "close" });
      return;
    }
    const enabled = rows.filter((row) => !row.disabled);
    const next = menuKeyTarget(
      e.key,
      enabled.length,
      enabled.indexOf(document.activeElement),
    );
    if (next < 0) return;
    e.preventDefault();
    enabled[next].focus();
  });

  document.body.append(menu);
  const first = rows.find((row) => !row.disabled);
  if (first) first.focus({ preventScroll: true });
  post({ t: "popover_size", w: menu.offsetWidth, h: menu.offsetHeight });
})();
