/* settings: backup and restore. Import reads a file and shows a preview before anything changes. */

const MAX_BACKUP_BYTES = 8 * 1024 * 1024;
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
      drawBackupChooser(backupUi);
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
  drawBackupPreview(backupUi);
};

/* The file picker that starts a restore; `ui` is the open panel (status line, buttons, host). */
function drawBackupChooser(ui) {
  const input = el("input");
  input.type = "file";
  input.accept = ".poof,.json,application/json";
  input.hidden = true;
  input.onchange = async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      ui.status.classList.add("error");
      ui.status.textContent = "That file is too large to be a backup.";
      return;
    }
    ui.busy(true);
    ui.restoring = false;
    ui.status.classList.remove("error");
    ui.status.textContent = "Reading…";
    send({ cmd: "preview_backup", data: await file.text() });
  };
  ui.host.replaceChildren(
    el(
      "p",
      "note intro",
      "Choose a backup file to see what is in it. Nothing changes until you confirm.",
    ),
    actions(btn("", "Choose a backup…", () => input.click())),
    input,
  );
}

function backupSection() {
  const status = el("div", "note");
  status.setAttribute("role", "status");
  const exportChoice = new Set(BACKUP_PARTS.map((p) => p[0]));
  const exportBtn = btn("primary sm", "Export backup", () => {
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
    host,
    restoring: false,
    busy: (on) => {
      host.querySelectorAll("button").forEach((b) => (b.disabled = on));
      exportBtn.disabled = on;
    },
  };
  backupUi = ui;
  if (backupPreview) drawBackupPreview(ui);
  else drawBackupChooser(ui);
  const exportChips = chipSet(
    BACKUP_PARTS,
    exportChoice,
    null,
    "Parts to back up",
  );
  return [
    field(
      "Back up",
      el(
        "p",
        "note intro",
        "Saves a .poof file to your Downloads folder. Passwords, cookies, history and open tabs are not included.",
      ),
      exportChips,
      actions(exportBtn, status),
    ),
    field("Restore", host),
  ];
}
