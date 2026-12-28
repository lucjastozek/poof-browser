/* The parts of one download row that downloads.js lays out: its progress bar, its buttons and the drag-out. */
const DOWNLOAD_DRAG_START_PX = 6; // pointer travel with the button held before a drag starts
const DOWNLOAD_CLICK_SHIELD_MS = 400; // a click this soon after a drag is the drag ending, not a click
let downloadDragEndedAt = -DOWNLOAD_CLICK_SHIELD_MS;

function paintDownloadProgress(refs, d) {
  refs.meta.textContent = DownloadText.metaText(d);
  refs.meta.classList.toggle(
    "err",
    d.status === "failed" || (d.status === "completed" && d.missing),
  );
  if (!DownloadText.isLive(d)) return;
  const hasTotal = d.total > 0;
  refs.bar.classList.toggle("unknown", !hasTotal && d.status === "active");
  refs.bar.classList.toggle("paused", d.status === "paused");
  refs.fill.style.width = hasTotal
    ? Math.min(100, (d.received / d.total) * 100) + "%"
    : "";
}

function downloadActions(d) {
  const out = [];
  const tool = (icon, tip, cmd) => {
    const b = ib("close", tip, () => send({ cmd, id: d.id }));
    b.replaceChildren(typeof icon === "string" ? ic(icon) : icon);
    return b;
  };
  if (d.status === "active")
    out.push(tool(ic("pause", 16), "Pause", "pause_download"));
  if (d.status === "paused")
    out.push(tool(ic("play", 16), "Resume", "resume_download"));
  if (DownloadText.isLive(d))
    out.push(tool("close", "Cancel download", "cancel_download"));
  else {
    if (d.status === "completed")
      out.push(tool("folder-2", "Show in folder", "show_download"));
    out.push(tool("close", "Remove from list", "remove_download"));
  }
  return out;
}

/* A finished download can be dragged out of the list onto a page or into another app. Native code runs
   the drag, which takes over the pointer, so this only decides when it starts; the buttons keep working. */
function armDownloadDrag(row, d) {
  row.onpointerdown = (e) => {
    if (e.button !== 0 || e.target.closest(".d-actions")) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const stop = () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("pointerup", stop, true);
      document.removeEventListener("pointercancel", stop, true);
    };
    const move = (m) => {
      if (!(m.buttons & 1)) return stop();
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < DOWNLOAD_DRAG_START_PX)
        return;
      stop();
      downloadDragEndedAt = performance.now();
      send({ cmd: "drag_download", id: d.id });
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("pointerup", stop, true);
    document.addEventListener("pointercancel", stop, true);
  };
  // No browser-style drag of the row's text or icon competing with the native drag.
  row.ondragstart = (e) => e.preventDefault();
}
