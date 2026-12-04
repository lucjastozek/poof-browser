/* ---------- downloads (Ctrl+J) ----------
   A toolbar button with a progress ring (shown once there is something to show) and a
   popover that floats over the page you are on (the page stays live, so a download can be dragged
   straight onto it). The native side pushes the complete list with
   `window.__setDownloads(rows)`: at most a few times a second while something downloads, and
   never otherwise. Uses the helpers from scripts/core (el, ib, ic, $, send, hostOf, dayLabel,
   formatBytes, formatTimeLeft), the global `ov` and `S`, and the tokens from
   styles/foundation/theme.css. */
(() => {
  const { isLive, extBadge, metaText } = DownloadText;
  const NS = "http://www.w3.org/2000/svg";
  const RING_RADIUS = 12;
  const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
  const DRAG_START_PX = 6; // pointer travel with the button held before a drag starts
  const CLICK_SHIELD_MS = 400; // a click this soon after a drag is the drag ending, not a click

  let rows = [];
  let shown = "";
  let panel = null;
  let topWrap = null;
  let list = null;
  let isOpen = false;
  let openedActive = null;
  let reported = "";
  let resizeWatch = null;
  let unseen = false;
  let known = null;
  let dragEndedAt = -CLICK_SHIELD_MS;
  const live = new Map();

  /* ----- toolbar button ----- */
  const button = el("button", "ib");
  button.id = "dlBtn";
  button.type = "button";
  button.hidden = true;
  const ring = document.createElementNS(NS, "svg");
  ring.setAttribute("class", "ring");
  ring.setAttribute("viewBox", "0 0 28 28");
  ring.setAttribute("aria-hidden", "true");
  const track = document.createElementNS(NS, "circle");
  const bar = document.createElementNS(NS, "circle");
  for (const [circle, cls] of [
    [track, "track"],
    [bar, "bar"],
  ]) {
    circle.setAttribute("class", cls);
    circle.setAttribute("cx", "14");
    circle.setAttribute("cy", "14");
    circle.setAttribute("r", String(RING_RADIUS));
    ring.append(circle);
  }
  bar.style.strokeDasharray = String(RING_LENGTH);
  bar.style.strokeDashoffset = String(RING_LENGTH);
  button.append(ring, ic("download-2", 16), el("span", "dot"));
  const toolbar = $("pageToolbar");
  toolbar.insertBefore(button, toolbar.querySelector(".urlwrap").nextSibling);
  button.onclick = () => toggle();

  function updateButton() {
    const running = rows.filter(isLive);
    let received = 0;
    let total = 0;
    for (const d of running) {
      if (d.total > 0) {
        received += d.received;
        total += d.total;
      }
    }
    const fraction = total > 0 ? Math.min(1, received / total) : 0;
    button.hidden = rows.length === 0;
    button.classList.toggle("busy", running.length > 0);
    button.classList.toggle("indeterminate", running.length > 0 && total === 0);
    button.classList.toggle("unseen", unseen && !isOpen);
    bar.style.strokeDashoffset = String(RING_LENGTH * (1 - fraction));
    const label = running.length
      ? "Downloading " +
        running.length +
        (running.length === 1 ? " file" : " files") +
        (total > 0 ? " · " + Math.round(fraction * 100) + "%" : "")
      : "Downloads (Ctrl+J)";
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  /* A finished download the user has not looked at yet gets a dot on the button. */
  function trackFinished() {
    const next = new Map(rows.map((d) => [d.id, d.status]));
    if (known) {
      for (const [id, status] of next) {
        const was = known.get(id);
        if (status === "completed" && (was === "active" || was === "paused"))
          unseen = true;
      }
    }
    known = next;
  }

  /* ----- rows ----- */

  function paintProgress(refs, d) {
    refs.meta.textContent = metaText(d);
    refs.meta.classList.toggle(
      "err",
      d.status === "failed" || (d.status === "completed" && d.missing),
    );
    if (!isLive(d)) return;
    const hasTotal = d.total > 0;
    refs.bar.classList.toggle("unknown", !hasTotal && d.status === "active");
    refs.bar.classList.toggle("paused", d.status === "paused");
    refs.fill.style.width = hasTotal
      ? Math.min(100, (d.received / d.total) * 100) + "%"
      : "";
  }

  function actionsFor(d) {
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
    if (isLive(d))
      out.push(tool("close", "Cancel download", "cancel_download"));
    else {
      if (d.status === "completed")
        out.push(tool("folder-2", "Show in folder", "show_download"));
      out.push(tool("close", "Remove from list", "remove_download"));
    }
    return out;
  }

  /* A finished download can be dragged out of the list onto a page (upload) or into another
     app. Native code runs the drag, which takes over the pointer until the button is released,
     so this only decides when it starts. The row's buttons keep working as buttons. */
  function armDrag(row, d) {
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
        if (Math.hypot(m.clientX - x0, m.clientY - y0) < DRAG_START_PX) return;
        stop();
        dragEndedAt = performance.now();
        send({ cmd: "drag_download", id: d.id });
      };
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", stop, true);
      document.addEventListener("pointercancel", stop, true);
    };
    // No browser-style drag of the row's text or icon competing with the native drag.
    row.ondragstart = (e) => e.preventDefault();
  }

  function buildRow(d) {
    const row = el(
      "div",
      "d-row" +
        (isLive(d) ? " live" : "") +
        (d.status === "completed" ? " done" : ""),
    );
    row.tabIndex = 0;
    row.dataset.id = d.id;
    const name = el("div", "d-name", d.name);
    name.title = d.path || d.name;
    if (d.status === "completed" && d.missing) row.classList.add("gone");
    const meta = el("div", "d-meta");
    const fill = el("i");
    const barEl = el("div", "d-bar");
    barEl.append(fill);
    barEl.hidden = !isLive(d);
    const body = el("div", "d-body");
    body.append(name, meta, barEl);
    const actions = el("div", "d-actions");
    actions.append(...actionsFor(d));
    row.append(extBadge(d.name), body, actions);
    const refs = { meta, bar: barEl, fill };
    paintProgress(refs, d);
    if (d.status === "completed") {
      const open = () => {
        if (performance.now() - dragEndedAt < CLICK_SHIELD_MS) return;
        send({ cmd: "open_download", id: d.id });
      };
      row.onclick = open;
      if (!d.missing) armDrag(row, d);
      row.onkeydown = (e) => {
        if (e.key === "Enter" && e.target === row) {
          e.preventDefault();
          open();
        }
      };
    }
    live.set(d.id, refs);
    return row;
  }

  function render() {
    if (!list) return;
    list.replaceChildren();
    live.clear();
    if (!rows.length) {
      topWrap.querySelector("h1").textContent = "Downloads";
      list.append(el("div", "d-empty", "No downloads yet."));
      return;
    }
    let card = null;
    let last = "";
    let firstGroup = true;
    topWrap.querySelector("h1").textContent = dayLabel(rows[0].ts);
    for (const d of rows) {
      const label = dayLabel(d.ts);
      if (label !== last) {
        last = label;
        if (firstGroup) firstGroup = false;
        else list.append(el("div", "d-day", label));
        card = el("div", "d-card");
        list.append(card);
      }
      card.append(buildRow(d));
    }
  }

  /* Same rows in the same states: only the numbers moved, so update them in place. */
  const signature = () =>
    rows.map((d) => d.id + d.status + d.missing).join("|");

  window.__setDownloads = (incoming) => {
    rows = Array.isArray(incoming) ? incoming : [];
    trackFinished();
    updateButton();
    if (!isOpen) return;
    const now = signature();
    if (now !== shown) {
      shown = now;
      render();
      return;
    }
    for (const d of rows) {
      const refs = live.get(d.id);
      if (refs && isLive(d)) paintProgress(refs, d);
    }
  };

  /* ----- view ----- */
  function build() {
    if (panel) return;
    panel = el("div");
    panel.id = "downloads-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Downloads");
    const top = el("div", "d-top");
    topWrap = el("div", "d-wrap");
    const head = el("div", "d-head");
    head.append(
      el("h1", "", "Downloads"),
      ib("close", "Close downloads", close),
    );
    topWrap.append(head);
    top.append(topWrap);
    const scroll = el("div", "d-scroll");
    list = el("div", "d-wrap");
    scroll.append(list);
    panel.append(top, scroll);
    document.body.append(panel);
  }

  /* Native page views always draw above this one, so the popover can only show over the page
     by having the page cut a hole where it sits: tell native code the box, whenever it moves. */
  function report() {
    if (!isOpen || !panel) return;
    const r = panel.getBoundingClientRect();
    const key = [r.left, r.top, r.width, r.height].map(Math.round).join(",");
    if (key === reported) return;
    reported = key;
    send({
      cmd: "downloads_panel",
      open: true,
      x: r.left,
      y: r.top,
      w: r.width,
      h: r.height,
    });
  }

  function open() {
    build();
    openedActive = S ? S.active : null;
    unseen = false;
    panel.hidden = false;
    isOpen = true;
    shown = signature();
    render();
    updateButton();
    reported = "";
    report();
    if (window.ResizeObserver) {
      resizeWatch = new ResizeObserver(report);
      resizeWatch.observe(panel);
    }
    send({ cmd: "list_downloads" });
    panel.querySelector(".d-row, .btn, .ib")?.focus();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    if (resizeWatch) resizeWatch.disconnect();
    resizeWatch = null;
    reported = "";
    updateButton();
    send({ cmd: "downloads_panel", open: false });
  }

  function toggle() {
    if (isOpen) {
      close();
      return;
    }
    // The history view is full-area and hides the page: swap it out first.
    const history = $("history-panel");
    if (history && !history.hidden && window.__toggleHistory)
      window.__toggleHistory();
    open();
  }
  window.__toggleDownloads = toggle;
  window.__closeDownloads = close;

  /* Opening history while this view is up replaces it. */
  const baseToggleHistory = window.__toggleHistory;
  if (baseToggleHistory) {
    window.__toggleHistory = () => {
      close();
      baseToggleHistory();
    };
  }

  // Switching tabs closes it; navigating inside the same tab does not (the page stays usable).
  const baseSetState = window.__setState;
  window.__setState = (s) => {
    baseSetState(s);
    if (isOpen && s.active !== openedActive) close();
  };
  // The popover's x depends on the window width.
  addEventListener("resize", report);
  addEventListener("blur", close);

  // A press anywhere else in the browser chrome dismisses it (presses on the page never reach
  // this view). The toolbar button toggles it by itself.
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!isOpen || !e.target.closest) return;
      if (e.target.closest("#downloads-panel") || e.target.closest("#dlBtn"))
        return;
      close();
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      close();
    }
  });
})();
