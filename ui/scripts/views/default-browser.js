/* ---------- default browser ----------
   Shared by the Settings row and the welcome tour. The native side answers `default_browser_status`
   with `window.__setDefaultBrowser({supported, is_default})`. It sends the same answer again when
   the browser window gets focus back, because the user has usually just come back from the system's
   Default apps page. "Check again" asks once more by hand, in case a focus change was missed. */

/* A headline and a hint, in the same two-line style as the other settings rows. */
const DEFAULT_BROWSER_TEXT = {
  checking: ["Checking…", ""],
  yes: [
    "poof is your default browser",
    "Links and web files you open from other apps come here",
  ],
  no: [
    "poof is not your default browser",
    "Make it the one that opens links and web files from other apps",
  ],
  unsupported: [
    "Not available yet",
    "Setting the default browser is not supported on this system",
  ],
};

/* The status as words, and whether the button that makes poof the default is needed. */
function describeDefaultBrowser(status) {
  const supported = !!status.supported;
  const isDefault = supported && !!status.is_default;
  let text = DEFAULT_BROWSER_TEXT.no;
  if (!supported) text = DEFAULT_BROWSER_TEXT.unsupported;
  else if (isDefault) text = DEFAULT_BROWSER_TEXT.yes;
  return { text, isDefault, canMakeDefault: supported && !isDefault };
}

/* The view that asked last receives the answer. */
let defaultBrowserRender = null;
window.__setDefaultBrowser = (status) => {
  if (defaultBrowserRender) defaultBrowserRender(status);
};

/* Asks now, and again whenever this window gets focus back. `render(status)` gets every answer;
   once `isOpen()` turns false the watch stops. */
function watchDefaultBrowser(render, isOpen) {
  const recheck = () => {
    if (!isOpen()) {
      window.removeEventListener("focus", recheck);
      if (defaultBrowserRender === render) defaultBrowserRender = null;
      return;
    }
    send({ cmd: "default_browser_status" });
  };
  defaultBrowserRender = render;
  window.addEventListener("focus", recheck);
  send({ cmd: "default_browser_status" });
}

/* The Settings row: a status mark, the words, and the actions the state needs. */
function defaultBrowserSettingsField() {
  const mark = el("span", "status-mark");
  mark.setAttribute("aria-hidden", "true");
  mark.append(ic("refresh-2", 17));
  const title = el("span", null, DEFAULT_BROWSER_TEXT.checking[0]);
  const hint = el("small", null, DEFAULT_BROWSER_TEXT.checking[1]);
  const text = el("span", "t");
  text.append(title, hint);
  const makeDefault = btn("sm primary", "Make default", () => {
    makeDefault.disabled = true;
    send({ cmd: "set_default_browser" });
  });
  makeDefault.hidden = true;
  const recheck = btn("sm ghost", "Check again", () => {
    recheck.disabled = true;
    send({ cmd: "default_browser_status" });
  });
  recheck.setAttribute(
    "aria-label",
    "Check again whether poof is the default browser",
  );
  const buttons = el("div", "status-actions");
  buttons.append(makeDefault, recheck);
  const row = el("div", "default-browser status-row");
  row.dataset.tone = "idle";
  row.toggleAttribute("data-busy", true);
  row.append(mark, text, buttons);
  watchDefaultBrowser(
    (status) => {
      if (!row.isConnected) return;
      const view = describeDefaultBrowser(status);
      title.textContent = view.text[0];
      hint.textContent = view.text[1];
      row.dataset.tone = view.isDefault
        ? "ok"
        : status.supported
          ? "info"
          : "idle";
      row.toggleAttribute("data-busy", false);
      mark.replaceChildren(ic(view.isDefault ? "check" : "earth", 17));
      makeDefault.hidden = !view.canMakeDefault;
      makeDefault.disabled = false;
      recheck.disabled = false;
    },
    () => row.isConnected,
  );
  return field("Default browser", row);
}
