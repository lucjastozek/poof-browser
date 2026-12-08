/* settings: the Privacy tab and the import panel. */

/* How long data is kept, as the stops of a slider (hours, and the words shown under each stop). */
const RETENTION_CHOICES = [
  ["24", "1 day"],
  ["48", "2 days"],
  ["72", "3 days"],
  ["168", "1 week"],
  ["336", "2 weeks"],
];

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
  const retentionControl = (key, allowOff) => {
    const options = allowOff
      ? [["0", "Off"], ...RETENTION_CHOICES]
      : RETENTION_CHOICES;
    return stepSlider(
      options,
      nearestChoice(options, +values[key]),
      (value) => {
        values[key] = value;
        save();
      },
      labels[key],
    );
  };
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
        true,
      ),
      settingRow(
        "Cookies",
        "May sign you out of websites",
        retentionControl("cookie_retention_hours", true),
        true,
      ),
      settingRow(
        "Cache",
        "Remove older cached files",
        retentionControl("cache_retention_hours", true),
        true,
      ),
      settingRow(
        "Browsing history",
        "Remove older history entries",
        retentionControl("history_retention_hours", true),
        true,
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
let importOwner = null; // the status line of the import that is running: only it shows the result
let importRuns = []; // the import buttons on screen, so all of them unlock when it ends

/* Controls on screen at once are few; older entries are dropped. A button is registered before its
   page is attached, so entries are not checked for being connected here. */
const IMPORT_RUNS_MAX = 8;

function registerImportRun(run) {
  importRuns.push(run);
  importRuns = importRuns.slice(-IMPORT_RUNS_MAX);
}

/* A button that starts the import `cmd` with the choices `payload()` returns at click time. Its
   status line shows progress, then the result that `__importFinished` reports. */
function importAction(label, cmd, payload, status) {
  const run = btn("primary", label, () => {
    if (importBusy) return;
    importBusy = true;
    importOwner = status;
    run.disabled = true;
    status.classList.remove("error");
    status.textContent = "Importing…";
    send({ cmd, ...payload() });
  });
  run.disabled = importBusy;
  registerImportRun(run);
  return run;
}

/* The native side reports when it is done (also if the panel was closed meanwhile). */
window.__importFinished = ({ ok, message }) => {
  importBusy = false;
  const owner = importOwner;
  importOwner = null;
  importRuns.forEach((run) => (run.disabled = false));
  if (owner && owner.isConnected) {
    owner.textContent = message;
    owner.classList.toggle("error", !ok);
  }
  if (window.__toast) window.__toast(message);
};

/* The Arc settings: what it brings, the choices, and the button. */
function arcImportField() {
  const choice = { spaces: true, passwords: true };
  const status = el("div", "note", importBusy ? "Importing…" : "");
  status.setAttribute("role", "status");
  const run = importAction(
    "Import from Arc",
    "import_arc",
    () => ({ ...choice }),
    status,
  );
  return field(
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
  );
}

/* The Chrome settings: passwords only, with the limit that Chrome imposes. */
function chromeImportField() {
  const status = el("div", "note", "");
  status.setAttribute("role", "status");
  const run = importAction(
    "Import from Chrome",
    "import_chrome",
    () => ({}),
    status,
  );
  return field(
    "Chrome",
    el(
      "p",
      "note intro",
      "Quit Chrome first. Chrome 127 and newer encrypt saved passwords in a way poof cannot open yet, so most of them are skipped and reported in the result.",
    ),
    actions(run, status),
  );
}

function importPanel() {
  return [...backupSection(), arcImportField(), chromeImportField()];
}
