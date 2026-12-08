/* The "Version & updates" row in General settings. The native side answers `update_status` with
   `window.__setUpdateStatus({version, status})`. `version` is the installed release. `status.state`
   is off, checking, up_to_date, available, downloading, ready, download_failed or failed;
   `status.version` is the release on offer, and `checked_at` is milliseconds since the Unix epoch.
   Each state reads as one line of words, a mark, and the buttons that make sense next. */
const updateStatusTime = (ms) =>
  new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

const lastChecked = (status) =>
  status.checked_at
    ? "last checked " + updateStatusTime(status.checked_at)
    : "";

const joinParts = (...parts) => parts.filter(Boolean).join(" · ");

/* For each state: the headline, the line under it, the mark's icon and tone, whether it is busy,
   and the names of the buttons it offers (see UPDATE_BUTTONS). */
const UPDATE_VIEWS = {
  off: (version) => ({
    title: "Updates are off in this build",
    hint: joinParts("Version " + version, "only Windows release builds check"),
    icon: "lock",
    tone: "idle",
    actions: [],
  }),
  checking: (version) => ({
    title: "Checking for updates…",
    hint: "Version " + version,
    icon: "refresh-2",
    tone: "idle",
    busy: true,
    actions: [],
  }),
  up_to_date: (version, status) => ({
    title: "poof is up to date",
    hint: joinParts("Version " + version, lastChecked(status)),
    icon: "check",
    tone: "ok",
    actions: ["check"],
  }),
  available: (version, status) => ({
    title: `Version ${status.version} is ready to install`,
    hint: joinParts("You have " + version, lastChecked(status)),
    icon: "download-2",
    tone: "info",
    actions: ["accept", "later"],
  }),
  downloading: (version, status) => ({
    title: `Downloading version ${status.version}…`,
    hint: "It installs when poof closes",
    icon: "download-2",
    tone: "info",
    busy: true,
    actions: [],
  }),
  ready: (version, status) => ({
    title: `Version ${status.version} is downloaded`,
    hint: "It installs when poof closes, or restart now",
    icon: "check",
    tone: "info",
    actions: ["restart"],
  }),
  download_failed: (version, status) => ({
    title: `Couldn’t download version ${status.version}`,
    hint: "Check your connection, then try again",
    icon: "close",
    tone: "bad",
    actions: ["retry"],
  }),
  failed: (version, status) => ({
    title: "Couldn’t check for updates",
    hint: joinParts("Version " + version, lastChecked(status)),
    icon: "close",
    tone: "bad",
    actions: ["retry"],
  }),
};

/* Each named button: the label, the style, and the command it sends. */
const UPDATE_BUTTONS = {
  check: () => btn("sm", "Check again", () => send({ cmd: "check_updates" })),
  retry: () =>
    btn("sm primary", "Try again", () => send({ cmd: "check_updates" })),
  accept: () =>
    btn("sm primary", "Update now", () => send({ cmd: "update_accept" })),
  later: () => btn("sm ghost", "Later", () => send({ cmd: "update_later" })),
  restart: () =>
    btn("sm primary", "Restart now", () => send({ cmd: "update_restart" })),
};

function updateStatusField() {
  const mark = el("span", "status-mark");
  mark.setAttribute("aria-hidden", "true");
  const title = el("span", null, "Checking for updates…");
  const hint = el("small", null, "");
  const text = el("span", "t");
  text.append(title, hint);
  const buttons = el("div", "status-actions");
  const row = el("div", "default-browser status-row update-status");
  row.dataset.tone = "idle";
  row.append(mark, text, buttons);

  window.__setUpdateStatus = ({ version, status }) => {
    if (!row.isConnected) return;
    const make = UPDATE_VIEWS[status.state] || UPDATE_VIEWS.checking;
    const view = make(version, status);
    title.textContent = view.title;
    hint.textContent = view.hint;
    mark.replaceChildren(ic(view.icon, 17));
    row.dataset.tone = view.tone;
    row.toggleAttribute("data-busy", !!view.busy);
    buttons.replaceChildren(
      ...view.actions.map((name) => UPDATE_BUTTONS[name]()),
    );
  };
  send({ cmd: "update_status" });
  return field("Version & updates", row);
}
