/* settings: the preview of a backup file, with a switch per part that the file holds. */

function pluralWord(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}

function backupIntro(p) {
  const when = p.created ? new Date(p.created * 1000).toLocaleDateString() : "";
  return el(
    "p",
    "note intro",
    "Backup" +
      (when ? " from " + when : "") +
      ". Pick what to bring in. Everything you have now stays as it is.",
  );
}

function backupSpaceDetail(s) {
  return (
    s.profile +
    " · " +
    pluralWord(s.tabs, "tab", "tabs") +
    ", " +
    pluralWord(s.folders, "folder", "folders") +
    (s.exists
      ? " · already here" +
        (s.tabs ? ", " + pluralWord(s.new_tabs, "new tab", "new tabs") : "")
      : " · new")
  );
}

/* One switch per space, then how to treat spaces that already exist. */
function backupSpaceRows(p, choice) {
  const rows = [
    el(
      "div",
      "note",
      p.has_space_content
        ? "Spaces"
        : "Spaces (names only, so rules and schedules have somewhere to point)",
    ),
  ];
  for (const s of p.spaces) {
    rows.push(
      switchRow(s.name, backupSpaceDetail(s), true, (on) =>
        on ? choice.spaces.add(s.key) : choice.spaces.delete(s.key),
      ),
    );
  }
  if (p.spaces.some((s) => s.exists))
    rows.push(
      segmented(
        [
          ["merge", "Merge"],
          ["separate", "Keep both"],
          ["skip", "Skip"],
        ],
        "merge",
        (v) => (choice.existing = v),
        "When a space already exists",
      ),
      el(
        "p",
        "note",
        "Merge adds only the tabs and folders you do not have. Keep both makes a second space with a number after its name.",
      ),
    );
  return rows;
}

function backupPreviewRows(p, choice) {
  const rows = [backupIntro(p)];
  if (p.spaces.length) rows.push(...backupSpaceRows(p, choice));
  const part = (key, label, hint, count) =>
    count > 0 &&
    rows.push(switchRow(label, hint, true, (on) => (choice[key] = on)));
  part(
    "favorites",
    "Favorites",
    pluralWord(p.favorites, "site", "sites"),
    p.favorites,
  );
  part(
    "boosts",
    "Boosts",
    pluralWord(p.boosts.new, "new", "new") +
      ", " +
      p.boosts.same +
      " already here, " +
      p.boosts.changed +
      " different",
    p.boosts.total,
  );
  if (p.boosts.changed > 0)
    rows.push(
      switchRow(
        "Replace my boosts for the same sites",
        "Off keeps yours when a site has a boost in both",
        false,
        (on) => (choice.replace_boosts = on),
      ),
    );
  part(
    "links",
    "Air Traffic Control",
    pluralWord(p.links, "rule", "rules"),
    p.links,
  );
  part(
    "shortcuts",
    "Keyboard shortcuts",
    pluralWord(p.shortcuts, "change", "changes"),
    p.shortcuts,
  );
  part(
    "schedules",
    "Space schedule",
    pluralWord(p.schedules, "entry", "entries"),
    p.schedules,
  );
  return rows;
}

/* Draws the preview of `backupPreview` in the open panel `ui`, with Import and Cancel. */
function drawBackupPreview(ui) {
  const p = backupPreview;
  const choice = {
    spaces: new Set(p.spaces.map((s) => s.key)),
    favorites: p.favorites > 0,
    boosts: p.boosts.total > 0,
    replace_boosts: false,
    links: p.links > 0,
    shortcuts: p.shortcuts > 0,
    schedules: p.schedules > 0,
    existing: "merge",
  };
  const go = btn("primary", "Import", () => {
    ui.busy(true);
    ui.restoring = true;
    ui.status.classList.remove("error");
    ui.status.textContent = "Importing…";
    send({ cmd: "apply_backup", ...choice, spaces: [...choice.spaces] });
  });
  const cancel = btn("", "Cancel", () => {
    backupPreview = null;
    ui.status.textContent = "";
    drawBackupChooser(ui);
  });
  ui.host.replaceChildren(...backupPreviewRows(p, choice), actions(go, cancel));
}
