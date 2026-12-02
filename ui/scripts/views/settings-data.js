/* settings: the Privacy tab and the import panel. */

function privacyPanel() {
  const retention = S.profile_cleanup || {};
  const values = {
    tab_retention_hours: String(retention.tab_retention_hours ?? 48),
    cookie_retention_hours: String(retention.cookie_retention_hours ?? 0),
    cache_retention_hours: String(retention.cache_retention_hours ?? 0),
    history_retention_hours: String(retention.history_retention_hours ?? 0),
  };
  const save = () =>
    send({
      cmd: "update_profile_cleanup",
      ...Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, Number(v)]),
      ),
    });
  const labels = {
    tab_retention_hours: "Inactive tabs",
    cookie_retention_hours: "Cookies",
    cache_retention_hours: "Cache",
    history_retention_hours: "Browsing history",
  };
  const retentionControl = (key, allowOff) =>
    retentionPills(labels[key], values[key], allowOff, (value) => {
      values[key] = value;
      save();
    });
  return [
    passwordSettingsField(),
    field(
      "Automatic cleanup",
      el(
        "p",
        "note intro",
        "Choose how long data stays in this profile before it is cleared.",
      ),
      settingRow(
        "Inactive tabs",
        "Close tabs after they have been unused",
        retentionControl("tab_retention_hours", false),
      ),
      settingRow(
        "Cookies",
        "May sign you out of websites",
        retentionControl("cookie_retention_hours", true),
      ),
      settingRow(
        "Cache",
        "Remove older cached files",
        retentionControl("cache_retention_hours", true),
      ),
      settingRow(
        "Browsing history",
        "Remove older history entries",
        retentionControl("history_retention_hours", true),
      ),
    ),
    el(
      "p",
      "panel-foot",
      "Settings are shared by every space using this profile. Pinned tabs and favorites are exempt from automatic closing.",
    ),
  ];
}

/* ---- import from other browsers ---- */
let importBusy = false;
let importUis = []; // the buttons and status lines of the import panel that is open

/* The native side reports when it is done (also if the panel was closed meanwhile). */
window.__importFinished = ({ ok, message }) => {
  importBusy = false;
  for (const ui of importUis) {
    if (!ui.status.isConnected) continue;
    ui.run.disabled = false;
    ui.status.textContent = message;
    ui.status.classList.toggle("error", !ok);
  }
  if (window.__toast) window.__toast(message);
};

function importPanel() {
  const choice = { spaces: true, passwords: true };
  const status = el("div", "note", importBusy ? "Importing…" : "");
  status.setAttribute("role", "status");
  const run = btn("primary", "Import from Arc", () => {
    if (importBusy) return;
    importBusy = true;
    run.disabled = true;
    status.classList.remove("error");
    status.textContent = "Importing…";
    send({ cmd: "import_arc", ...choice });
  });
  run.disabled = importBusy;
  const chromeStatus = el("div", "note", "");
  chromeStatus.setAttribute("role", "status");
  const chromeRun = btn("primary", "Import from Chrome", () => {
    if (importBusy) return;
    importBusy = true;
    chromeRun.disabled = true;
    chromeStatus.classList.remove("error");
    chromeStatus.textContent = "Importing…";
    send({ cmd: "import_chrome" });
  });
  chromeRun.disabled = importBusy;
  importUis = [
    { run, status },
    { run: chromeRun, status: chromeStatus },
  ];
  return [
    ...backupSection(),
    field(
      "Arc",
      el(
        "p",
        "note intro",
        "Quit Arc first so its saved passwords can be read. Nothing here is replaced: spaces, profiles and passwords you already have are kept.",
      ),
      switchRow(
        "Profiles, spaces and tabs",
        "Spaces with their pinned tabs and folders, favorites, and the profiles they use",
        choice.spaces,
        (on) => (choice.spaces = on),
      ),
      switchRow(
        "Passwords",
        "Saved logins of each Arc profile (Windows only)",
        choice.passwords,
        (on) => (choice.passwords = on),
      ),
      actions(run, status),
    ),
    field(
      "Chrome",
      el(
        "p",
        "note intro",
        "Quit Chrome first. Chrome 127 and newer encrypt saved passwords in a way poof cannot open yet, so most of them are skipped and reported in the result.",
      ),
      actions(chromeRun, chromeStatus),
    ),
  ];
}
