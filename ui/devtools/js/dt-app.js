/* DevTools panel: the shell: tabs, startup, and what the other parts call on each other. */
"use strict";

const DT = (() => {
  const TABS = [
    ["elements", "Elements"],
    ["console", "Console"],
  ];
  const tabButtons = {};
  const panes = {};
  let current = "elements";

  function showTab(id) {
    current = id;
    for (const [name, button] of Object.entries(tabButtons)) {
      const on = name === id;
      button.classList.toggle("on", on);
      button.setAttribute("aria-selected", String(on));
      panes[name].hidden = !on;
    }
    if (id === "console") ConsoleInput.focus();
  }

  /** Opens a source file (with line and column, counted from 1) in the user's editor. */
  const openSource = (url, line, column) =>
    post({ t: "open", u: url, l: line, c: column });

  /** Theme and accent colour from the browser, which owns them. */
  function config({ dark, accent }) {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    if (/^#[0-9a-fA-F]{3,8}$/.test(accent || ""))
      document.documentElement.style.setProperty("--space", accent);
  }

  function banner(text) {
    const old = $("dt-banner");
    if (old) old.remove();
    if (!text) return;
    const note = h("div", "dt-banner", text);
    note.id = "dt-banner";
    document.body.prepend(note);
  }

  /** Switches the protocol domains on; the page then replays what it already logged. */
  async function start() {
    const results = await Promise.allSettled(
      ["Runtime", "Log", "DOM", "CSS", "Overlay"].map((domain) =>
        cdp.send(domain + ".enable", {}),
      ),
    );
    if (results.some((r) => r.status === "rejected")) {
      banner("DevTools could not attach to this page.");
    }
    DomModel.loadDocument();
  }

  function build() {
    const root = $("dt-root");
    const bar = h("div", "dt-tabs");
    bar.setAttribute("role", "tablist");
    for (const [id, label] of TABS) {
      const button = h("button", "dt-tab", label);
      button.type = "button";
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => showTab(id));
      tabButtons[id] = button;
      bar.append(button);
    }
    root.append(bar);

    const elements = h("section", "dt-pane dt-pane-elements");
    const toolbar = h("div", "dt-toolbar");
    const split = h("div", "dt-split");
    const tree = h("div", "dt-tree-view");
    const side = h("aside", "dt-side");
    const crumbs = h("div", "dt-crumbs");
    split.append(tree, side);
    elements.append(toolbar, split, crumbs);
    panes.elements = elements;

    const console_ = h("section", "dt-pane dt-pane-console");
    panes.console = console_;
    root.append(elements, console_);

    ElementsTools.build(toolbar, crumbs);
    Styles.build(side);
    Elements.init(tree);
    Console.init(console_);
    ConsoleInput.init(console_);
    showTab(current);
  }

  /** The panel now shows another page: forget the old one's messages and tree. */
  function reset() {
    Console.clear();
    banner("");
    start();
  }

  window.__devtools = { config, banner, reset };
  build();
  post({ t: "ready" });
  start();

  return {
    showTab,
    openSource,
    revealNode: (objectId) => Elements.revealObject(objectId),
  };
})();
