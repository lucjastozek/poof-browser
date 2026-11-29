/* The "Version & updates" row in General settings: the installed version and the update checker.
   The native side answers `update_status` with `window.__setUpdateStatus({version, status})`.
   `status.state` is off, checking, up_to_date, available or failed; `checked_at` is milliseconds
   since the Unix epoch. Shares its look with the default-browser row. */
const updateStatusTime = (ms) =>
  new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/* The headline and the hint under it, from the checker's state. */
function updateStatusText(status) {
  const checked = status.checked_at
    ? "Last checked " + updateStatusTime(status.checked_at)
    : "";
  switch (status.state) {
    case "off":
      return [
        "Updates are off in this build",
        "Only Windows release builds check for updates",
      ];
    case "up_to_date":
      return ["poof is up to date", checked];
    case "available":
      return [`Version ${status.version} is available`, checked];
    case "failed":
      return ["Couldn’t check for updates", checked];
    default:
      return ["Checking for updates…", ""];
  }
}

function updateStatusField() {
  const title = el("span", null, "poof");
  const hint = el("small", null, "Checking for updates…");
  const text = el("span", "t");
  text.append(title, hint);
  const check = btn("sm", "Check for updates", () => {
    check.disabled = true;
    send({ cmd: "check_updates" });
  });
  const row = el("div", "default-browser update-status");
  row.append(text, check);

  window.__setUpdateStatus = ({ version, status }) => {
    if (!row.isConnected) return;
    const [head, detail] = updateStatusText(status);
    title.textContent = "poof " + version;
    hint.textContent = detail ? head + " · " + detail : head;
    check.hidden = status.state === "off";
    check.disabled = status.state === "checking";
  };
  send({ cmd: "update_status" });
  return field("Version & updates", row);
}
