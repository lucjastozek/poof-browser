/* DevTools panel: the Network tab. Every request the page makes while the tab is open, as rows
   with a waterfall: filter by kind or text, choose one to open its sheet. The network domain is
   switched on only while this tab shows, so a page nobody looks at is not tracked. */
"use strict";

const Network = (() => {
  const M = NetworkModel;
  const log = new M.RequestLog();
  const rows = new Map();
  const dirty = new Set();
  const filter = { group: "all", text: "", errors: false };
  let body, empty, summary, chips;
  let visible = false;
  let preserve = false;
  let cacheOff = false;
  let selected = 0;

  const cell = (cls) => h("span", "dt-n-c " + cls);

  function makeRow(e) {
    const row = h("div", "dt-n-row");
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    const bar = h("span", "dt-n-c wf");
    bar.append(h("i", "dt-n-bar"));
    row.append(
      cell("name"),
      cell("status"),
      cell("type"),
      cell("size"),
      cell("time"),
      bar,
    );
    row.addEventListener("click", () => select(e));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        select(e);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step =
          event.key === "ArrowDown"
            ? "nextElementSibling"
            : "previousElementSibling";
        let next = row[step];
        while (next && next.hidden) next = next[step];
        if (next && next.focus) next.focus();
      }
    });
    return row;
  }

  function fill(row, e) {
    const [name, status, type, size, time] = row.children;
    const { name: label, host } = M.nameOf(e.url);
    name.replaceChildren(
      h("span", "dt-n-name", label),
      h("span", "dt-n-host", host),
    );
    name.title = e.url;
    status.textContent = M.statusText(e);
    status.className = "dt-n-c status " + M.tone(e);
    type.textContent = e.type;
    size.textContent = M.sizeText(e);
    const ms = M.duration(e);
    time.textContent = ms === null ? "…" : M.formatTime(ms);
    row.classList.toggle("sel", e.uid === selected);
    row.hidden = !M.matches(e, filter);
  }

  function paintBars() {
    const origin = log.origin;
    let last = origin;
    for (const e of log.items)
      last = Math.max(last, e.end === null ? e.start : e.end);
    const span = Math.max(200, last - origin);
    for (const e of log.items) {
      const row = rows.get(e.uid);
      if (!row || row.hidden) continue;
      const { left, width, wait } = M.bar(e, origin, span);
      const bar = row.lastChild.firstChild;
      bar.style.setProperty("--l", String(left * 100) + "%");
      bar.style.setProperty("--w", String(width * 100) + "%");
      bar.style.setProperty("--wait", String(wait * 100) + "%");
      bar.className = "dt-n-bar " + M.tone(e);
    }
  }

  function paintSummary() {
    const shown = log.items.filter((e) => M.matches(e, filter));
    const moved = log.items.reduce((a, e) => a + (e.fromCache ? 0 : e.size), 0);
    const last = log.items.reduce(
      (a, e) => Math.max(a, e.end === null ? 0 : e.end),
      0,
    );
    const parts = [
      shown.length + (shown.length === 1 ? " request" : " requests"),
      M.formatSize(moved) + " transferred",
    ];
    if (last) parts.push("finished in " + M.formatTime(last - log.origin));
    summary.textContent = parts.join(" · ");
    empty.hidden = log.items.length > 0;
  }

  const draw = perFrame(() => {
    for (const uid of log.takeRemoved()) {
      const el = rows.get(uid);
      if (el) el.remove();
      rows.delete(uid);
    }
    for (const e of log.items) {
      let row = rows.get(e.uid);
      if (!row) {
        row = makeRow(e);
        rows.set(e.uid, row);
        body.append(row);
      } else if (!dirty.has(e.uid)) continue;
      fill(row, e);
      NetworkSheet.update(e);
    }
    dirty.clear();
    paintBars();
    paintSummary();
  });

  function touch(e) {
    dirty.add(e.uid);
    draw();
  }

  function applyFilter() {
    for (const e of log.items) dirty.add(e.uid);
    draw();
  }

  function select(e) {
    const before = rows.get(selected);
    selected = e.uid;
    if (before) before.classList.remove("sel");
    const row = rows.get(e.uid);
    if (row) row.classList.add("sel");
    NetworkSheet.open(e);
  }

  function deselect() {
    const row = rows.get(selected);
    if (row) {
      row.classList.remove("sel");
      row.focus();
    }
    selected = 0;
  }

  function clear() {
    log.clear();
    NetworkSheet.close();
    NetworkSheet.forget();
    selected = 0;
    draw();
  }

  const reload = () =>
    cdp
      .send("Runtime.evaluate", { expression: "location.reload()" })
      .catch(() => {});

  function button(text, onClick) {
    const el = h("button", "dt-btn", text);
    el.type = "button";
    el.addEventListener("click", () => onClick(el));
    return el;
  }

  function toggle(text, initial, onChange) {
    const el = button(text, () => {
      const on = el.getAttribute("aria-pressed") !== "true";
      el.setAttribute("aria-pressed", String(on));
      onChange(on);
    });
    el.setAttribute("aria-pressed", String(initial));
    return el;
  }

  function toolbar() {
    const bar = h("div", "dt-n-bar-top");
    const input = h("input", "dt-n-filter");
    input.type = "search";
    input.placeholder = "Filter by address";
    input.setAttribute("aria-label", "Filter requests by address");
    input.addEventListener("input", () => {
      filter.text = input.value.trim().toLowerCase();
      applyFilter();
    });
    input.addEventListener("keydown", (event) => event.stopPropagation());
    chips = h("div", "dt-n-chips");
    for (const [id, text] of M.TYPES) {
      const chip = h("button", "dt-n-chip", text);
      chip.type = "button";
      chip.dataset.id = id;
      chip.setAttribute("aria-pressed", String(id === filter.group));
      chip.addEventListener("click", () => {
        filter.group = id;
        for (const other of chips.children)
          other.setAttribute("aria-pressed", String(other.dataset.id === id));
        applyFilter();
      });
      chips.append(chip);
    }
    const errors = toggle("Errors only", false, (on) => {
      filter.errors = on;
      applyFilter();
    });
    const keep = toggle("Preserve log", false, (on) => {
      preserve = on;
    });
    const cache = toggle("Disable cache", false, (on) => {
      cacheOff = on;
      if (visible)
        cdp
          .send("Network.setCacheDisabled", { cacheDisabled: on })
          .catch(() => {});
    });
    bar.append(
      button("Clear", clear),
      input,
      chips,
      errors,
      keep,
      cache,
      button("Reload", reload),
    );
    return bar;
  }

  function header() {
    const head = h("div", "dt-n-row dt-n-headrow");
    for (const [cls, text] of [
      ["name", "Name"],
      ["status", "Status"],
      ["type", "Type"],
      ["size", "Size"],
      ["time", "Time"],
      ["wf", "Waterfall"],
    ])
      head.append(h("span", "dt-n-c " + cls, text));
    return head;
  }

  function on(name, handler) {
    cdp.on(name, (params) => {
      if (!visible) return;
      const e = handler(params);
      if (e) touch(e);
    });
  }

  function build(pane) {
    body = h("div", "dt-n-list");
    empty = h("div", "dt-empty dt-n-empty");
    empty.append(
      document.createTextNode("Requests show here while this tab is open. "),
      button("Reload the page", reload),
    );
    summary = h("div", "dt-n-summary");
    const scroller = h("div", "dt-n-scroll");
    scroller.append(header(), body, empty);
    pane.append(toolbar(), scroller, summary);
    NetworkSheet.init(pane);
    on("Network.requestWillBeSent", (p) => {
      const made = log.willBeSent(p);
      const before = log.items[log.items.length - 2];
      if (before && before.redirected) touch(before);
      return made;
    });
    on("Network.responseReceived", (p) => log.response(p));
    on("Network.loadingFinished", (p) => log.finished(p));
    on("Network.loadingFailed", (p) => log.failed(p));
    on("Network.requestServedFromCache", (p) => log.cached(p));
    // A new page starts a new list, unless the user wants to keep the old one.
    cdp.on("Runtime.executionContextsCleared", () => {
      if (visible && !preserve) clear();
    });
    paintSummary();
  }

  function setVisible(on) {
    if (on === visible) return;
    visible = on;
    if (on) {
      cdp
        .send("Network.enable", {
          maxTotalBufferSize: 10000000,
          maxResourceBufferSize: 2000000,
        })
        .then(
          () =>
            cacheOff &&
            cdp.send("Network.setCacheDisabled", { cacheDisabled: true }),
        )
        .catch(() => {});
    } else {
      cdp.send("Network.disable", {}).catch(() => {});
    }
  }

  return { build, setVisible, deselect };
})();
