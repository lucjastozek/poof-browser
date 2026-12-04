/* ---------- light / dark ---------- */
const mq = matchMedia("(prefers-color-scheme: dark)");
let pref = "system";
function applyMode(p) {
  pref = p;
  document.documentElement.dataset.theme =
    p === "system" ? (mq.matches ? "dark" : "light") : p;
}
mq.addEventListener("change", () => applyMode(pref));
applyMode("system");

/* The theme the user picked (System, Light or Dark): shown at once and kept by the browser.
   Settings and the welcome tour both change it through here. */
function setTheme(k) {
  S.theme = k;
  applyMode(k);
  send({ cmd: "set_theme", theme: k });
}
