/* ---------- default browser ----------
   Shared by the Settings row and the welcome tour. The native side answers `default_browser_status`
   with `window.__setDefaultBrowser({supported, is_default})`. On Windows the user confirms the change
   in the system settings, so the status is asked again whenever this window gets focus back. */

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

function defaultBrowserSettingsField() {
  const title = el("span", null, DEFAULT_BROWSER_TEXT.checking[0]);
  const hint = el("small", null, DEFAULT_BROWSER_TEXT.checking[1]);
  const text = el("span", "t");
  text.append(title, hint);
  const action = btn("btn sm", "Make default", () => {
    action.disabled = true;
    send({ cmd: "set_default_browser" });
  });
  action.hidden = true;
  const row = el("div", "default-browser");
  row.append(text, action);
  watchDefaultBrowser(
    (status) => {
      if (!row.isConnected) return;
      const view = describeDefaultBrowser(status);
      title.textContent = view.text[0];
      hint.textContent = view.text[1];
      action.hidden = !view.canMakeDefault;
      action.disabled = false;
    },
    () => row.isConnected,
  );
  return field("Default browser", row);
}
