/* settings: the Developer tab's own rows (where the developer tools open and how big they are). The
   rest of the tab comes from dev-settings.js. */

/* A small picture of a dock side: the page, with the tools panel on the chosen edge. */
function dockPreview(side) {
  const picture = el("span", "pv-dock");
  picture.dataset.side = side;
  picture.setAttribute("aria-hidden", "true");
  picture.append(el("span", "pv-dock-page"), el("span", "pv-dock-panel"));
  return picture;
}

function developerPanel() {
  const dock = optionCards(
    [
      { value: "right", title: "Right", preview: dockPreview("right") },
      { value: "left", title: "Left", preview: dockPreview("left") },
      { value: "bottom", title: "Bottom", preview: dockPreview("bottom") },
      { value: "top", title: "Top", preview: dockPreview("top") },
    ],
    S.devtools_position,
    (value) => {
      S.devtools_position = value;
      send({ cmd: "devtools_position", position: value });
    },
    "Developer tools dock",
  );
  const sizes = [
    ["320", "Narrow"],
    ["420", "Default"],
    ["560", "Wide"],
  ];
  const size = stepSlider(
    sizes,
    nearestChoice(sizes, S.devtools_size || 420),
    (value) => {
      S.devtools_size = Number(value);
      send({ cmd: "devtools_size", size: Number(value), persist: true });
    },
    "Developer tools size",
  );
  return [
    field(
      "Developer tools",
      settingRow(
        "Dock position",
        "Where the panel opens next to the page",
        dock,
        true,
      ),
      settingRow("Panel size", "Drag to a stop, or click one", size, true),
    ),
    ...devSettingsFields(),
  ];
}
