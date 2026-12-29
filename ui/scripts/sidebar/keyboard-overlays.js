/* Overlays for the keyboard layer: menus return focus, dialogs and panels get a role, first focus and a
   Tab trap, and icon-only buttons get an accessible name. */
(() => {
  const side = $("side");

  // Menus give focus back to where they were opened.
  new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.removedNodes) {
        const from = n.__from;
        if (!from || n.isConnected) continue;
        n.__from = null;
        const active = document.activeElement;
        if (active && active !== document.body && !n.contains(active)) continue;
        const key = from.dataset ? window.__navKeyOf(from) : null;
        if (!(key && window.__focusNavKey(key)) && from.isConnected)
          from.focus({ preventScroll: true });
      }
  }).observe(side, { childList: true });

  // Dialogs: role, first focus and a Tab trap.
  const FOCUSABLE =
    'button:not([disabled]),a[href],input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
  const focusables = (root) =>
    [...root.querySelectorAll(FOCUSABLE)].filter(
      (n) => n.getClientRects().length && !n.closest("[hidden]"),
    );
  const stage = $("stage");
  new MutationObserver(() => {
    const m = stage.querySelector(".dlg, .settings-modal");
    if (!m || m.__a11y) return;
    m.__a11y = true;
    m.setAttribute("role", "dialog");
    m.setAttribute("aria-modal", "true");
    if (!m.getAttribute("aria-label"))
      m.setAttribute(
        "aria-label",
        (m.querySelector("h2,h1") || {}).textContent || "Dialog",
      );
    requestAnimationFrame(() => {
      if (m.contains(document.activeElement)) return;
      const first =
        m.querySelector("[autofocus],input.inp,input,textarea") ||
        focusables(m)[0];
      first && first.focus({ preventScroll: true });
    });
  }).observe(stage, { childList: true, subtree: true });
  function trap(root, e) {
    if (e.key !== "Tab" || e.ctrlKey || e.altKey) return;
    const list = focusables(root);
    if (!list.length) return;
    const first = list[0],
      last = list[list.length - 1];
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !root.contains(a))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (a === last || !root.contains(a))) {
      e.preventDefault();
      first.focus();
    }
  }
  document.addEventListener(
    "keydown",
    (e) => {
      const m = !stage.hidden && stage.querySelector(".dlg, .settings-modal");
      if (m && m.contains(document.activeElement)) trap(m, e);
      for (const id of PANELS) {
        const p = document.getElementById(id);
        if (p && !p.hidden && p.contains(document.activeElement)) trap(p, e);
      }
    },
    true,
  );

  // Popover panels (downloads, history, passwords): named, focus in, focus back.
  const PANELS = ["downloads-panel", "history-panel", "passwords-panel"];
  const PANEL_NAME = {
    "downloads-panel": "Downloads",
    "history-panel": "History",
    "passwords-panel": "Saved passwords",
  };
  const watched = new WeakSet();
  const returns = new Map();
  function panelState(p) {
    const open = p.isConnected && !p.hidden;
    if (open && !returns.has(p)) {
      const a = document.activeElement;
      returns.set(
        p,
        a && a !== document.body && !p.contains(a)
          ? { el: a, key: window.__navKeyOf(a) }
          : { el: null },
      );
      p.setAttribute("role", "dialog");
      p.setAttribute("aria-label", PANEL_NAME[p.id] || "Panel");
      requestAnimationFrame(() => {
        if (p.contains(document.activeElement)) return;
        const first = p.querySelector("input") || focusables(p)[0];
        first && first.focus({ preventScroll: true });
      });
    } else if (!open && returns.has(p)) {
      const r = returns.get(p);
      returns.delete(p);
      if (!document.hasFocus()) return;
      if (r.key && window.__focusNavKey(r.key)) return;
      if (r.el && r.el.isConnected) r.el.focus({ preventScroll: true });
      else if (S && S.active) send({ cmd: "focus_tab", id: S.active });
    }
  }
  const panelObs = new MutationObserver((rs) =>
    rs.forEach((r) => panelState(r.target)),
  );
  new MutationObserver(() => {
    for (const id of PANELS) {
      const p = document.getElementById(id);
      if (p && !watched.has(p)) {
        watched.add(p);
        panelObs.observe(p, { attributes: true, attributeFilter: ["hidden"] });
        panelState(p);
      }
    }
  }).observe(document.body, { childList: true });

  // Icon-only controls get a name from their tooltip (Voice Control says "click Close").
  const iconOnly = (b) => !b.textContent.trim();
  function nameIt(n) {
    if (n.matches("button,[role=button]") && iconOnly(n)) {
      const t = (n.getAttribute("title") || "").split("\n")[0];
      const fromTitle = n.dataset.nameFromTitle === "";
      if (
        t &&
        (fromTitle || !n.hasAttribute("aria-label")) &&
        n.getAttribute("aria-label") !== t
      ) {
        n.setAttribute("aria-label", t);
        n.dataset.nameFromTitle = "";
      }
    }
    if (n.matches("input:not([aria-label])") && n.placeholder)
      n.setAttribute("aria-label", n.placeholder);
  }
  const sweep = (root) => {
    if (root.nodeType !== 1) return;
    nameIt(root);
    root.querySelectorAll("button,[role=button],input").forEach(nameIt);
  };
  let queue = [],
    queued = false;
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "attributes") queue.push(r.target);
      else r.addedNodes.forEach((n) => queue.push(n));
    }
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const q = queue;
      queue = [];
      q.forEach((n) => n.isConnected && sweep(n));
    });
  }).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["title"],
  });
  sweep(document.body);
})();
