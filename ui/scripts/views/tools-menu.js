/* ---------- page tools: the topbar's one menu for what used to be its own buttons ----------
   Capture, reading view, device mode, developer tools and the extensions page live here now. Each item
   sends the command its shortcut sends, so the menu is one more way in, not a second implementation. The
   items are a pure function of the state (`pageToolItems`), so they are tested without the browser. The menu
   itself is shown by tools-popover.js. */

/* The PDF viewer is a page the browser draws itself: there is no page to capture, read or inspect. */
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

/* The items for the page `state` shows. `chordOf(id)` is the chord the person has for a browser action,
   or "". Without a page only Extensions is live, as it always was. */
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

/* The rows as the native popover is sent them. A separator stays "-". An item keeps what the view draws: its icon
   as markup (the view has no icon pack), not its `run` function, which stays in the sidebar. */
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
