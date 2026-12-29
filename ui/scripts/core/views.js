/* Where focus was before a full-area view opened, so closing it puts focus back. */
let viewReturn = null;
function saveViewFocus() {
  const a = document.activeElement;
  viewReturn =
    a && a !== document.body && !$("stage").contains(a)
      ? { el: a, key: window.__navKeyOf ? window.__navKeyOf(a) : null }
      : null;
}
function restoreViewFocus() {
  const r = viewReturn;
  viewReturn = null;
  if (r && r.key && window.__focusNavKey && window.__focusNavKey(r.key)) return;
  if (r && r.el && r.el.isConnected) r.el.focus({ preventScroll: true });
  else if (S && S.active) send({ cmd: "focus_tab", id: S.active });
}
/* A command that changes what is shown: close any full-area view first. */
function go(cmd) {
  if (ov) {
    viewReturn = null; // the page takes focus now
    ov = null;
    leaveView();
    $("stage").hidden = true;
    send({ cmd: "overlay", open: false });
  }
  send(cmd);
}
/* Shared cleanup when a full-area view closes or another opens. `keepPicture` leaves the picture of
   the page in place, for a floating view that replaces another floating view. */
function leaveView(keepPicture = false) {
  window.__trimSpaceIcons();
  if (window.__stopShortcutCapture) window.__stopShortcutCapture();
  if (window.__leaveTour) window.__leaveTour();
  if (keepPicture) return;
  const stage = $("stage");
  stage.classList.remove("has-backdrop");
  stage.style.removeProperty("--backdrop");
}
/* Views that float over a picture of the page that was showing; other views replace it. */
const SNAPSHOT_VIEWS = ["settings", "palette", "ext", "floatmenu"];

function openView(name) {
  if (window.__closeDownloads) window.__closeDownloads();
  const keepPicture =
    SNAPSHOT_VIEWS.includes(name) &&
    SNAPSHOT_VIEWS.includes(ov) &&
    $("stage").classList.contains("has-backdrop");
  const snapshot = SNAPSHOT_VIEWS.includes(name) && !ov && !!(S && S.active);
  if (!ov) saveViewFocus();
  leaveView(keepPicture);
  ov = name;
  $("stage").hidden = false;
  send({ cmd: "overlay", open: true, snapshot });
  buildView(name);
}
/* Views that appear only once the page's picture is in place (the extension menu), so the page, still
   on screen until then, cannot cover them. Each runs once. */
const backdropWaiters = [];
window.__whenBackdrop = (fn) => backdropWaiters.push(fn);

/* The browser calls this before it hides the page: with a picture of it, or with null when there is none.
   Then the browser is told (`backdrop_ready`) and hides the page. */
window.__pageBackdrop = (url) => {
  const finish = () => {
    // The picture has to be on screen before the browser hides the page. One frame only lays it out, so
    // the empty stage would show for a few frames; the second frame paints it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        backdropWaiters.splice(0).forEach((fn) => fn());
        send({ cmd: "backdrop_ready" });
      }),
    );
  };
  if (!url) return finish();
  const img = new Image();
  img.src = url;
  img
    .decode()
    .then(() => {
      if (SNAPSHOT_VIEWS.includes(ov)) {
        const stage = $("stage");
        stage.style.setProperty("--backdrop", "url(" + url + ")");
        stage.classList.add("has-backdrop");
      }
    })
    .catch(() => {})
    .then(finish);
};
function closeView() {
  applyColor(curSpace().color);
  if (!S || !S.active) {
    openView("blank");
    return;
  }
  ov = null;
  leaveView();
  $("stage").hidden = true;
  applyColor(curSpace().color);
  send({ cmd: "overlay", open: false });
  restoreViewFocus();
}

/* Closes a floating view when its backdrop is pressed. The panel's box counts as the panel, corners and
   gaps included, so a press there does not close it. */
function closeOnBackdropPress(wrap, panel) {
  wrap.addEventListener("pointerdown", (e) => {
    if (panel.contains(e.target)) return;
    const r = panel.getBoundingClientRect();
    const inBox =
      e.clientX >= r.left &&
      e.clientX <= r.right &&
      e.clientY >= r.top &&
      e.clientY <= r.bottom;
    if (!inBox) closeView();
  });
}
