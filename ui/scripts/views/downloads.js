/* Downloads (Ctrl+J): a toolbar button with a progress ring, and a popover over the live page (so a download
   can be dragged onto it). The native side pushes the list with `window.__setDownloads(rows)`, a few times a
   second while something downloads and never otherwise. Rows are built in downloads-rows.js. */
(() => {
  const { isLive, extBadge } = DownloadText;
  const NS = "http://www.w3.org/2000/svg";
  const RING_RADIUS = 12;
  const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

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
  const live = new Map();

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

  // A finished download the user has not looked at yet gets a dot on the button.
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
    actions.append(...downloadActions(d));
    row.append(extBadge(d.name), body, actions);
    const refs = { meta, bar: barEl, fill };
    paintDownloadProgress(refs, d);
    if (d.status === "completed") {
      const open = () => {
        if (performance.now() - downloadDragEndedAt < DOWNLOAD_CLICK_SHIELD_MS)
          return;
        send({ cmd: "open_download", id: d.id });
      };
      row.onclick = open;
      if (!d.missing) armDownloadDrag(row, d);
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

  // Same rows in the same states: only the numbers moved, so they are updated in place.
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
      if (refs && isLive(d)) paintDownloadProgress(refs, d);
    }
  };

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

  // Native page views draw above this one, so the page cuts a hole where the popover sits: the box is reported.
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
    const history = $("history-panel"); // a full-area view hides the page: swap it out first
    if (history && !history.hidden && window.__toggleHistory)
      window.__toggleHistory();
    open();
  }
  window.__toggleDownloads = toggle;
  window.__closeDownloads = close;

  // Opening history while this view is up replaces it.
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

  // A press in the browser chrome dismisses it; the toolbar button toggles it by itself.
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
