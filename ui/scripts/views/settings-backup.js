/* settings: backup and restore. */

/* ---- backup: everything that is yours, in one file; import shows a preview first ---- */
const BACKUP_PARTS = [
  ["spaces", "Spaces", "Pinned tabs and folders of every space"],
  ["favorites", "Favorites", "Sites kept at the top of the sidebar"],
  ["boosts", "Boosts", "Your styles, scripts and hidden elements per site"],
  ["links", "Air Traffic Control", "Which links open in which space"],
  ["shortcuts", "Keyboard shortcuts", "Only the ones you changed"],
  ["schedules", "Space schedule", "Which space opens at what time"],
];
let backupUi = null; // the panel that is open: its status line, buttons and preview area
let backupPreview = null;

window.__backupDone = ({ ok, message }) => {
  if (backupUi && backupUi.status.isConnected) {
    backupUi.busy(false);
    backupUi.status.textContent = message;
    backupUi.status.classList.toggle("error", !ok);
    if (ok && backupUi.restoring) {
      backupPreview = null;
      backupUi.drawChooser();
      backupUi.status.textContent = message;
    }
  }
  if (window.__toast) window.__toast(message);
};
window.__backupPreview = (p) => {
  if (!backupUi || !backupUi.status.isConnected) return;
  backupUi.busy(false);
  backupUi.status.classList.toggle("error", !p.ok);
  backupUi.status.textContent = p.ok ? "" : p.message;
  if (!p.ok) return;
  backupPreview = p;
  backupUi.drawPreview();
};

function backupSection() {
  const status = el("div", "note");
  status.setAttribute("role", "status");
  const exportChoice = new Set(BACKUP_PARTS.map((p) => p[0]));
  const exportBtn = btn("primary", "Export backup", () => {
    if (!exportChoice.size) return;
    ui.busy(true);
    ui.restoring = false;
    status.classList.remove("error");
    status.textContent = "Saving…";
    send({ cmd: "export_backup", categories: [...exportChoice] });
  });
  const host = el("div", "backup-host");
  const ui = {
    status,
    restoring: false,
    busy: (on) =>
      host.querySelectorAll("button").forEach((b) => (b.disabled = on)) ||
      (exportBtn.disabled = on),
    drawChooser,
    drawPreview,
  };
  backupUi = ui;

  function drawChooser() {
    const input = el("input");
    input.type = "file";
    input.accept = ".poof,.json,application/json";
    input.hidden = true;
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) {
        status.classList.add("error");
        status.textContent = "That file is too large to be a backup.";
        return;
      }
      ui.busy(true);
      ui.restoring = false;
      status.classList.remove("error");
      status.textContent = "Reading…";
      send({ cmd: "preview_backup", data: await file.text() });
    };
    host.replaceChildren(
      el(
        "p",
        "note intro",
        "Choose a backup file to see what is in it. Nothing changes until you confirm.",
      ),
      actions(btn("", "Choose a backup…", () => input.click())),
      input,
    );
  }

  function drawPreview() {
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
    const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
    const rows = [];
    const when = p.created
      ? new Date(p.created * 1000).toLocaleDateString()
      : "";
    rows.push(
      el(
        "p",
        "note intro",
        "Backup" +
          (when ? " from " + when : "") +
          ". Pick what to bring in. Everything you have now stays as it is.",
      ),
    );
    if (p.spaces.length) {
      rows.push(
        el(
          "div",
          "note",
          p.has_space_content
            ? "Spaces"
            : "Spaces (names only, so rules and schedules have somewhere to point)",
        ),
      );
      for (const s of p.spaces) {
        const detail =
          s.profile +
          " · " +
          plural(s.tabs, "tab", "tabs") +
          ", " +
          plural(s.folders, "folder", "folders") +
          (s.exists
            ? " · already here" +
              (s.tabs ? ", " + plural(s.new_tabs, "new tab", "new tabs") : "")
            : " · new");
        rows.push(
          switchRow(s.name, detail, true, (on) =>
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
    }
    const part = (key, label, hint, count) =>
      count > 0 &&
      rows.push(switchRow(label, hint, true, (on) => (choice[key] = on)));
    part(
      "favorites",
      "Favorites",
      plural(p.favorites, "site", "sites"),
      p.favorites,
    );
    part(
      "boosts",
      "Boosts",
      plural(p.boosts.new, "new", "new") +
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
      plural(p.links, "rule", "rules"),
      p.links,
    );
    part(
      "shortcuts",
      "Keyboard shortcuts",
      plural(p.shortcuts, "change", "changes"),
      p.shortcuts,
    );
    part(
      "schedules",
      "Space schedule",
      plural(p.schedules, "entry", "entries"),
      p.schedules,
    );
    const go = btn("primary", "Import", () => {
      ui.busy(true);
      ui.restoring = true;
      status.classList.remove("error");
      status.textContent = "Importing…";
      send({ cmd: "apply_backup", ...choice, spaces: [...choice.spaces] });
    });
    const cancel = btn("", "Cancel", () => {
      backupPreview = null;
      status.textContent = "";
      drawChooser();
    });
    host.replaceChildren(...rows, actions(go, cancel));
  }

  if (backupPreview) drawPreview();
  else drawChooser();
  const exportRows = BACKUP_PARTS.map(([key, label, hint]) =>
    switchRow(label, hint, true, (on) =>
      on ? exportChoice.add(key) : exportChoice.delete(key),
    ),
  );
  return [
    field(
      "Back up",
      el(
        "p",
        "note intro",
        "Saves a .poof file to your Downloads folder. Passwords, cookies, history and open tabs are not included.",
      ),
      ...exportRows,
      actions(exportBtn, status),
    ),
    field("Restore", host),
  ];
}
