/* The history view (Ctrl+H): a panel that sits where #stage does. Styles are in styles/views/history.css. */
(() => {
  const RETENTION = [
    [0, "Keep forever"],
    [24, "Clear after 1 day"],
    [48, "Clear after 2 days"],
    [72, "Clear after 3 days"],
    [168, "Clear after 1 week"],
    [336, "Clear after 2 weeks"],
  ];

  let panel = null;
  let list = null;
  let search = null;
  let select = null;
  let clearBtn = null;
  let entries = [];
  let isOpen = false;
  let openedActive = null;
  let openedUrl = null;
  let searchTimer = 0;
  let clearTimer = 0;

  // The favicon the visited sites already have for this host, if any.
  function faviconFor(host) {
    for (const s of (S && S.suggestions) || []) {
      if (s.favicon && hostOf(s.url) === host) return s.favicon;
    }
    return null;
  }

  function siteIcon(host) {
    const box = el("span", "ico");
    const src = faviconFor(host);
    if (src) {
      const img = el("img");
      img.src = src;
      img.alt = "";
      img.onerror = () => box.replaceChildren(host.charAt(0).toUpperCase());
      box.append(img);
    } else {
      box.textContent = host.charAt(0).toUpperCase();
    }
    return box;
  }

  function visit(h) {
    closeHistory(true);
    send({ cmd: "navigate", input: h.url });
  }

  function historyRow(h) {
    const host = hostOf(h.url);
    const r = el("div", "h-row");
    r.tabIndex = 0;
    r.title = h.url;
    const del = ib("close", "Remove from history", () =>
      send({ cmd: "delete_history", id: h.id }),
    );
    del.addEventListener("click", (e) => e.stopPropagation());
    r.append(
      el(
        "span",
        "h-time",
        new Date(h.ts * 1000).toLocaleTimeString(undefined, {
          hour: "numeric",
          minute: "2-digit",
        }),
      ),
      siteIcon(host),
      el("span", "h-title", h.title || h.url),
      el("span", "h-host", host),
      del,
    );
    r.onclick = () => visit(h);
    r.onkeydown = (e) => {
      if (e.key === "Enter" && e.target === r) {
        e.preventDefault();
        visit(h);
      }
    };
    return r;
  }

  // One card per day, under a heading with the day's label.
  function render() {
    if (!list) return;
    list.replaceChildren();
    if (!entries.length) {
      list.append(
        el(
          "div",
          "h-empty",
          search.value ? "No matching history." : "No history yet.",
        ),
      );
      return;
    }
    let card = null;
    let last = "";
    for (const h of entries) {
      const label = dayLabel(h.ts);
      if (label !== last) {
        last = label;
        list.append(el("div", "h-day", label));
        card = el("div", "h-card");
        list.append(card);
      }
      card.append(historyRow(h));
    }
  }

  function syncRetention() {
    const hours =
      (S && S.profile_cleanup && S.profile_cleanup.history_retention_hours) ||
      0;
    select.value = String(RETENTION.some(([h]) => h === hours) ? hours : 0);
  }

  function resetClear() {
    clearTimeout(clearTimer);
    clearBtn.classList.remove("sure");
    clearBtn.textContent = "Clear history";
  }

  function searchField() {
    search = el("input");
    search.type = "text";
    search.placeholder = "Search history";
    search.spellcheck = false;
    search.autocomplete = "off";
    search.setAttribute("aria-label", "Search history");
    search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(
        () => send({ cmd: "list_history", query: search.value }),
        150,
      );
    });
    const field = el("label", "field");
    field.append(ic("search", 16), search);
    return field;
  }

  function retentionSelect() {
    select = el("select", "h-keep");
    select.title = "How long history is kept";
    for (const [hours, text] of RETENTION) {
      const o = el("option", null, text);
      o.value = String(hours);
      select.append(o);
    }
    select.addEventListener("change", () => {
      const c = (S && S.profile_cleanup) || {};
      send({
        cmd: "update_profile_cleanup",
        tab_retention_hours: c.tab_retention_hours || 48,
        cookie_retention_hours: c.cookie_retention_hours || 0,
        cache_retention_hours: c.cache_retention_hours || 0,
        history_retention_hours: Number(select.value),
      });
    });
    return select;
  }

  // Two clicks to clear: confirm() dialogs are not available in this WebView.
  function clearButton() {
    clearBtn = el("button", "btn danger sm", "Clear history");
    clearBtn.type = "button";
    clearBtn.onclick = () => {
      if (clearBtn.classList.contains("sure")) {
        resetClear();
        send({ cmd: "clear_history" });
        return;
      }
      clearBtn.classList.add("sure");
      clearBtn.textContent = "Click again to confirm";
      clearTimer = setTimeout(resetClear, 3000);
    };
    return clearBtn;
  }

  function build() {
    if (panel) return;
    panel = el("div");
    panel.id = "history-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "History");

    const field = searchField();
    const head = el("div", "h-head");
    const tools = el("div", "h-tools");
    tools.append(
      retentionSelect(),
      clearButton(),
      ib("close", "Close history (Esc)", () => closeHistory(true)),
    );
    head.append(el("h1", null, "History"), tools);

    const top = el("div", "h-top");
    const topWrap = el("div", "h-wrap");
    topWrap.append(head, field);
    top.append(topWrap);

    const scroll = el("div", "h-scroll");
    list = el("div", "h-wrap");
    scroll.append(list);
    panel.append(top, scroll);
    document.body.append(panel);
  }

  function openHistory() {
    build();
    openedActive = S ? S.active : null;
    openedUrl = S ? S.url : null;
    search.value = "";
    resetClear();
    syncRetention();
    panel.hidden = false;
    isOpen = true;
    // Another full-area view already hides the page; otherwise hide it ourselves.
    if (!ov) send({ cmd: "overlay", open: true });
    send({ cmd: "list_history", query: "" });
    search.focus();
  }

  function closeHistory(notify) {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    if (notify && !ov) send({ cmd: "overlay", open: false });
  }

  window.__toggleHistory = () => (isOpen ? closeHistory(true) : openHistory());
  window.__setHistory = (rows) => {
    entries = Array.isArray(rows) ? rows : [];
    if (window.__paletteHistory) window.__paletteHistory(entries);
    if (isOpen) render();
  };

  // A tab or address change shows the page again on the native side, so only the panel is dropped.
  const baseSetState = window.__setState;
  window.__setState = (s) => {
    baseSetState(s);
    if (isOpen) {
      if (s.active !== openedActive || s.url !== openedUrl) closeHistory(false);
      else syncRetention();
    }
  };

  // A press in the sidebar leaves the history view (its resize handle excepted).
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (
        isOpen &&
        e.target.closest &&
        e.target.closest("#side") &&
        !e.target.closest("#side-resize")
      )
        closeHistory(true);
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      closeHistory(true);
    }
  });
})();
