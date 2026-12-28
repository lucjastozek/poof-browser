/* The topbar's page tools menu. Each item sends the command its shortcut sends; `pageToolItems` is a pure
   function of the state, so tools/tools-menu.test.js covers it. tools-popover.js shows the menu. */

/* The PDF viewer is drawn by the browser: there is no page to capture, read or inspect. */
function isPdfUrl(url) {
  try {
    const u = new URL(url || "");
    return (
      u.hostname === "poofpdf.localhost" ||
      (u.protocol === "poofpdf:" && u.hostname === "localhost") ||
      (["http:", "https:", "file:"].includes(u.protocol) &&
        u.pathname.toLowerCase().endsWith(".pdf"))
    );
  } catch (_) {
    return false;
  }
}

/* The items for the page `state` shows; `chordOf(id)` gives the chord for a browser action, or "". */
function pageToolItems(state, chordOf) {
  const active = !!(state && state.active);
  const pdf = isPdfUrl(state && state.url);
  const items = [
    {
      label: "Take a screenshot",
      icon: "camera",
      tint: "--tool-capture",
      hint: chordOf("capture"),
      disabled: !active || pdf,
      run: () => go({ cmd: "capture" }),
    },
    {
      label: "Reading view",
      icon: "eye",
      tint: "--tool-reading",
      hint: chordOf("reading_view"),
      disabled: !active || pdf,
      run: () => go({ cmd: "reading_toggle" }),
    },
    {
      label: "Device mode",
      icon: "cellphone",
      tint: "--tool-device",
      hint: chordOf("device_mode"),
      disabled: !active,
      run: () => go({ cmd: "device_toggle" }),
    },
  ];
  if (!pdf)
    items.push({
      label: "Developer tools",
      icon: "code",
      tint: "--tool-devtools",
      hint: chordOf("devtools_toggle"),
      disabled: !active,
      run: () => go({ cmd: "devtools_toggle" }),
    });
  items.push("-", {
    label: "Extensions",
    icon: "plugin-2",
    tint: "--tool-extensions",
    run: () => openExtensions(),
  });
  return items;
}

/* The rows the native popover is sent: the icon as markup (the view has no icon pack); `run` stays here. */
function toolRowsForPopover(items, iconMarkup) {
  return items.map((item) =>
    typeof item === "string"
      ? item
      : {
          label: item.label,
          icon: item.icon ? iconMarkup(item.icon) : "",
          tint: item.tint || "",
          hint: item.hint || "",
          disabled: !!item.disabled,
        },
  );
}
