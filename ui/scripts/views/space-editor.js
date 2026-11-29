/* Shown first in the icon picker, and embedded so they are there before the pack unpacks. */
const FEATURED_ICONS = [
  "house",
  "home-1",
  "home-2",
  "home-3",
  "home-4",
  "home-5",
  "home-6",
  "home-7",
  "building-1",
  "building-2",
  "store",
  "briefcase",
  "book-2",
  "calendar-1",
  "camera",
  "video",
  "film",
  "music",
  "headphone",
  "game-1",
  "palette",
  "brush",
  "pen",
  "pencil",
  "code",
  "terminal",
  "server",
  "laptop",
  "computer",
  "phone",
  "cloud",
  "sun",
  "moon",
  "star",
  "heart",
  "gift",
  "trophy",
  "rocket",
  "flag-1",
  "compass",
  "map",
  "earth",
  "globe",
  "flask",
  "bug",
  "leaf",
  "tree",
  "sparkles",
  "magic-1",
  "fire",
  "mail",
  "chat-1",
  "bell",
  "user-1",
  "group",
  "shopping-cart-1",
  "wallet",
  "bike",
  "car",
  "walk",
  "shield",
  "lock",
  "tool",
  "settings-3",
  "layers",
  "box",
  "folder",
  "file",
  "link",
  "clock-1",
  "eye",
  "bird",
  "cat",
  "dog",
  "fish",
  "rabbit",
];
/* ---------- space editor ---------- */
function buildSpace(v, mode) {
  const sp = curSpace(),
    add = mode === "add";
  const used = new Set(S.spaces.map((x) => x.color.toLowerCase()));
  let color = add
    ? PRESETS.find((c) => !used.has(c)) || PRESETS[5]
    : sp.color.toLowerCase();
  let icn = add
    ? "sparkles"
    : sp.icon.startsWith("svg:")
      ? sp.icon
      : spaceIconName(sp.icon);
  let [H, SA, V] = rgb2hsv(hex2rgb(color));
  V = Math.max(V, 0.2);
  applyColor(color);

  const chip = el("span", "bigchip");
  const name = el("input", "inp");
  name.value = add ? "" : sp.name;
  name.maxLength = 40;
  name.placeholder = "Name this space";
  name.setAttribute("aria-label", "Space name");
  const nrow = el("div", "namerow");
  nrow.append(chip, name);

  const grid = el("div", "icons");
  const iconSearch = el("input", "inp");
  iconSearch.placeholder = "Search icons";
  iconSearch.setAttribute("aria-label", "Search icons");
  const upload = el("input");
  upload.type = "file";
  upload.accept = ".svg,image/svg+xml";
  upload.hidden = true;
  const uploadBtn = btn("sm ghost", "Upload SVG", () => upload.click());
  // Thousands of inline SVG nodes are expensive; show the first batch and let search narrow it.
  const ICON_GRID_MAX = 300;
  const paintIcons = () => {
    const q = iconSearch.value.trim().toLowerCase();
    const all = [
      ...new Set([...FEATURED_ICONS, ...Object.keys(ICONS).sort()]),
    ].filter((n) => ICONS[n] && !n.endsWith("-fill") && n.includes(q));
    const names = all.slice(0, ICON_GRID_MAX);
    if (
      icn &&
      !icn.startsWith("svg:") &&
      ICONS[icn] &&
      !names.includes(icn) &&
      !q
    )
      names.unshift(icn);
    grid.replaceChildren(
      ...names.map((n) => {
        const b = el("button", n === icn ? "on" : "");
        b.type = "button";
        b.title = n.replace(/-/g, " ");
        b.setAttribute("aria-label", n);
        b.append(sic(n, 18));
        b.onclick = () => {
          icn = n;
          sync();
        };
        return b;
      }),
      ...(all.length > names.length
        ? [
            el(
              "div",
              "note",
              `Showing ${names.length} of ${all.length}. Search to find more.`,
            ),
          ]
        : []),
    );
  };
  iconSearch.addEventListener("input", paintIcons);
  uploadBtn.onclick = () => upload.click();
  upload.addEventListener("change", async () => {
    const f = upload.files && upload.files[0];
    if (!f) return;
    if (f.size > 16384) {
      window.__toast("SVG must be 16 KB or smaller");
      upload.value = "";
      return;
    }
    try {
      const clean = sanitizeSvg(await f.text());
      icn = "svg:" + btoa(unescape(encodeURIComponent(clean)));
      sync();
    } catch (e) {
      window.__toast("Could not use that SVG. Use simple paths and shapes.");
    } finally {
      upload.value = "";
    }
  });

  const W = 156,
    R = W / 2;
  const wheel = el("div", "wheel"),
    shade = el("div", "shade"),
    knob = el("div", "knob");
  wheel.tabIndex = 0;
  wheel.setAttribute("role", "slider");
  wheel.setAttribute("aria-label", "Color");
  shade.className = "shade";
  wheel.append(shade, knob);
  const sw = el("div", "swatches");
  const chromePreview = el("div", "chrome-preview");
  chromePreview.title = "Sidebar colour in this theme";
  const range = el("input");
  range.type = "range";
  range.min = 20;
  range.max = 100;
  range.setAttribute("aria-label", "Brightness");
  const hex = el("input", "inp hex");
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.setAttribute("aria-label", "Hex color");

  function fromHsv() {
    color = rgb2hex(hsv2rgb(H, SA, V));
    sync();
  }
  function setHex(c) {
    color = c.toLowerCase();
    [H, SA, V] = rgb2hsv(hex2rgb(color));
    V = Math.max(V, 0.2);
    sync();
  }
  function sync(skipHex) {
    applyColor(color);
    chip.style.background = color;
    chip.style.color = onColor(color);
    chip.replaceChildren(sic(icn, 20));
    const a = (H * Math.PI) / 180;
    knob.style.left = R + Math.sin(a) * SA * R + "px";
    knob.style.top = R - Math.cos(a) * SA * R + "px";
    knob.style.background = color;
    // The box under the presets shows the sidebar chrome this colour produces in the current theme.
    chromePreview.style.background = shownChromeColor() || color;
    shade.style.opacity = 1 - V;
    range.value = Math.round(V * 100);
    range.style.setProperty("--c0", rgb2hex(hsv2rgb(H, SA, 0.2)));
    range.style.setProperty("--c1", rgb2hex(hsv2rgb(H, SA, 1)));
    if (!skipHex) hex.value = color;
    [...sw.children].forEach((b, i) =>
      b.classList.toggle("on", PRESETS[i] === color),
    );
    [...grid.children].forEach((b) =>
      b.classList.toggle("on", b.getAttribute("aria-label") === icn),
    );
  }
  PRESETS.forEach((c) => {
    const b = el("button");
    b.type = "button";
    b.style.background = c;
    b.title = c;
    b.setAttribute("aria-label", c);
    b.onclick = () => setHex(c);
    sw.append(b);
  });
  const pick = (e) => {
    const r = wheel.getBoundingClientRect(),
      dx = e.clientX - (r.left + R),
      dy = e.clientY - (r.top + R);
    H = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    SA = Math.min(1, Math.hypot(dx, dy) / R);
    fromHsv();
  };
  wheel.onpointerdown = (e) => {
    wheel.setPointerCapture(e.pointerId);
    pick(e);
    wheel.onpointermove = pick;
    wheel.onpointerup = wheel.onpointercancel = () => {
      wheel.onpointermove = null;
    };
  };
  wheel.onkeydown = (e) => {
    const k = e.key;
    let used = true;
    if (k === "ArrowLeft") H = (H - 4 + 360) % 360;
    else if (k === "ArrowRight") H = (H + 4) % 360;
    else if (k === "ArrowUp") SA = Math.min(1, SA + 0.05);
    else if (k === "ArrowDown") SA = Math.max(0, SA - 0.05);
    else used = false;
    if (used) {
      e.preventDefault();
      fromHsv();
    }
  };
  range.oninput = () => {
    V = range.value / 100;
    fromHsv();
  };
  hex.oninput = () => {
    const m = hex.value.trim().replace(/^#?/, "#");
    if (/^#[0-9a-f]{6}$/i.test(m)) {
      color = m.toLowerCase();
      [H, SA, V] = rgb2hsv(hex2rgb(color));
      V = Math.max(V, 0.2);
      sync(true);
    }
  };
  hex.onblur = () => {
    hex.value = color;
  };

  const pside = el("div", "pside");
  const shRow = el("div", "shade-row");
  shRow.append(el("span", "label", "Brightness"), range);
  const previewRow = el("div", "preview-row");
  previewRow.append(el("span", "label", "Preview"), chromePreview);
  pside.append(sw, shRow, previewRow);
  const picker = el("div", "picker");
  picker.append(wheel, pside);
  const hexRow = el("div", "row2");
  hex.style.maxWidth = "120px";
  hexRow.append(hex);

  const iconTools = el("div", "row2");
  iconTools.append(iconSearch, uploadBtn);
  const body = [
    nrow,
    field("Icon", iconTools, grid),
    field("Color", picker, hexRow),
  ];
  let prof, np;
  if (add) {
    let chosen = sp.profile_id;
    const chips = el("div", "chips");
    const paintChips = () => {
      chips.replaceChildren(
        ...S.profiles.map((p) => {
          const c = el(
            "button",
            "chip" + (p.id === chosen && !np.value ? " on" : ""),
            p.name,
          );
          c.type = "button";
          c.onclick = () => {
            chosen = p.id;
            np.value = "";
            paintChips();
          };
          return c;
        }),
      );
    };
    np = el("input", "inp");
    np.placeholder = "Or start a new profile, like Work";
    np.maxLength = 40;
    np.oninput = paintChips;
    prof = {
      get value() {
        return chosen;
      },
    };
    paintChips();
    body.push(
      field(
        "Profile",
        chips,
        np,
        el(
          "div",
          "note",
          "A profile keeps its own logins, cookies and extensions. Spaces in the same profile share favorites.",
        ),
      ),
    );
  }
  const save = () => {
    const b = { name: name.value.trim() || "Space", icon: icn, color };
    if (add)
      go({
        cmd: "add_space",
        ...b,
        profile_id: prof.value,
        new_profile: np.value,
      });
    else {
      send({ cmd: "edit_space", id: S.current, ...b });
      closeView();
    }
  };
  const foot = [];
  if (!add && S.spaces.length > 1) {
    const d = btn("ghost danger", "Delete space");
    // No confirmation: the delete can be undone from the toast (or with Ctrl+Z).
    d.onclick = () => go({ cmd: "delete_space", id: S.current });
    foot.push(d);
  }
  foot.push(
    el("span", "grow"),
    btn("ghost", "Cancel", closeView),
    btn("primary", add ? "Create space" : "Save", save),
  );
  dialog(v, add ? "New space" : "Edit space", body, foot);
  name.onkeydown = (e) => {
    if (e.key === "Enter") save();
  };
  paintIcons();
  sync();
  // The full icon set is fetched from the native side only while this editor is open.
  window.__loadSpaceIcons().then(() => {
    if (ov && ov.startsWith("space")) {
      if (!add && !icn.startsWith("svg:") && ICONS[spaceIconName(sp.icon)])
        icn = spaceIconName(sp.icon);
      paintIcons();
      sync();
    }
  });
  setTimeout(() => name.focus(), 30);
}
