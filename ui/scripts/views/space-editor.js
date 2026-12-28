/* The space editor: a dialog that names, icons and colours a space, and for a new one picks its profile. */

const MAX_SPACE_SVG_BYTES = 16384;

/* The "Upload SVG" button. `onIcon(value)` gets the sanitised icon as "svg:<base64>". */
function spaceUploadButton(onIcon) {
  const upload = el("input");
  upload.type = "file";
  upload.accept = ".svg,image/svg+xml";
  upload.hidden = true;
  const uploadBtn = btn("sm ghost", "Upload SVG", () => upload.click());
  upload.addEventListener("change", async () => {
    const f = upload.files && upload.files[0];
    if (!f) return;
    if (f.size > MAX_SPACE_SVG_BYTES) {
      window.__toast("SVG must be 16 KB or smaller");
      upload.value = "";
      return;
    }
    try {
      const clean = sanitizeSvg(await f.text());
      onIcon("svg:" + btoa(unescape(encodeURIComponent(clean))));
    } catch {
      window.__toast("Could not use that SVG. Use simple paths and shapes.");
    } finally {
      upload.value = "";
    }
  });
  return uploadBtn;
}

/* The profile a new space joins: one of the existing profiles, or a new name typed below them. */
function spaceProfileField(startId) {
  let chosen = startId;
  const chips = el("div", "chips");
  const np = el("input", "inp");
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
  np.placeholder = "Or start a new profile, like Work";
  np.maxLength = 40;
  np.oninput = paintChips;
  paintChips();
  return {
    field: field(
      "Profile",
      chips,
      np,
      el(
        "div",
        "note",
        "A profile keeps its own logins, cookies and extensions. Spaces in the same profile share favorites.",
      ),
    ),
    profileId: () => chosen,
    newProfile: () => np.value,
  };
}

function buildSpace(v, mode) {
  const sp = curSpace(),
    add = mode === "add";
  const used = new Set(S.spaces.map((x) => x.color.toLowerCase()));
  const startColor = add
    ? PRESETS.find((c) => !used.has(c)) || PRESETS[5]
    : sp.color.toLowerCase();
  let icn = add
    ? "sparkles"
    : sp.icon.startsWith("svg:")
      ? sp.icon
      : spaceIconName(sp.icon);
  applyColor(startColor);

  const chip = el("span", "bigchip");
  const name = el("input", "inp");
  name.value = add ? "" : sp.name;
  name.maxLength = 40;
  name.placeholder = "Name this space";
  name.setAttribute("aria-label", "Space name");
  const nrow = el("div", "namerow");
  nrow.append(chip, name);

  // The icon chooser: MingCute icons and emoji, each in thematic sections, searchable by name.
  const iconChooser = spaceIconChooser(icn, (value) => {
    icn = value;
    sync();
  });
  const uploadBtn = spaceUploadButton((value) => {
    icn = value;
    sync();
  });
  const colorPicker = spaceColorPicker(startColor, (skipHex) => sync(skipHex));

  function sync(skipHex) {
    const color = colorPicker.color();
    applyColor(color);
    chip.style.background = color;
    chip.style.color = onColor(color);
    chip.replaceChildren(sic(icn, 20));
    colorPicker.paint(skipHex);
    iconChooser.select(icn);
  }

  const iconTools = el("div", "row2");
  iconTools.append(uploadBtn);
  const body = [
    nrow,
    field("Icon", iconChooser.el, iconTools),
    field("Color", colorPicker.picker, colorPicker.hexRow),
  ];
  const profile = add ? spaceProfileField(sp.profile_id) : null;
  if (profile) body.push(profile.field);
  const save = () => {
    const b = {
      name: name.value.trim() || "Space",
      icon: icn,
      color: colorPicker.color(),
    };
    if (add)
      go({
        cmd: "add_space",
        ...b,
        profile_id: profile.profileId(),
        new_profile: profile.newProfile(),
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
  sync();
  // The full icon set is fetched from the native side only while this editor is open. A saved
  // name that is spelled differently from the embedded one is resolved once the set is in.
  window.__loadSpaceIcons().then(() => {
    if (ov && ov.startsWith("space")) {
      if (!add && !icn.startsWith("svg:") && ICONS[spaceIconName(sp.icon)])
        icn = spaceIconName(sp.icon);
      iconChooser.select(icn);
      sync();
    }
  });
  setTimeout(() => name.focus(), 30);
}
