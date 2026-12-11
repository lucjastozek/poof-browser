/* DevTools panel: the Elements tab's toolbar (pick an element, search), breadcrumbs, editing and
   the right-click menu. */
"use strict";

const ElementsTools = (() => {
  const FORCED_STATES = [
    ":hover",
    ":active",
    ":focus",
    ":focus-within",
    ":visited",
  ];
  const forced = new Map();
  const pickButtons = new Set();
  let crumbsEl;
  let pickButton;
  let picking = false;
  let aiming = false;
  let inspectMode = false;
  let menuEl = null;
  const search = { id: "", total: 0, at: 0, label: null };

  const call = (method, params) =>
    cdp.send(method, params).then(
      (reply) => {
        cdp.send("DOM.markUndoableState", {}).catch(() => {});
        return reply;
      },
      (error) =>
        Console.add({
          level: "warning",
          text: method + ": " + errorText(error),
        }),
    );

  /** How many elements in the page each selector matches (-1 for one the page cannot parse). */
  const COUNT_MATCHES =
    "(list => list.map(s => { try { return document.querySelectorAll(s).length; } catch (e) { return -1; } }))";

  async function countMatches(selectors) {
    const reply = await cdp.send("Runtime.evaluate", {
      expression: COUNT_MATCHES + "(" + JSON.stringify(selectors) + ")",
      returnByValue: true,
    });
    if (reply.exceptionDetails) throw new Error("counting matches failed");
    return reply.result && Array.isArray(reply.result.value)
      ? reply.result.value
      : null;
  }

  /** Copies the shortest selector that picks out this element and no other on the page. */
  async function copySelector(node) {
    const found = CssSelector.plan(node);
    let counts = null;
    try {
      counts = await countMatches(found.candidates);
    } catch (error) {
      Console.add({
        level: "warning",
        text: "Copy selector: " + errorText(error),
      });
    }
    copyText(CssSelector.pick(found, counts));
  }

  /* ----- breadcrumbs ----- */

  function crumbs(node) {
    crumbsEl.textContent = "";
    const chain = [];
    for (let at = node; at; at = at.parent)
      if (at.type === 1) chain.unshift(at);
    for (const item of chain) {
      const button = h("button", "dt-crumb" + (item === node ? " on" : ""));
      button.type = "button";
      const id = (item.attrs.find((pair) => pair[0] === "id") || [])[1];
      const cls = (
        (item.attrs.find((pair) => pair[0] === "class") || [])[1] || ""
      )
        .trim()
        .split(/\s+/)[0];
      button.textContent =
        item.local + (id ? "#" + id : "") + (cls ? "." + cls : "");
      button.addEventListener("click", () =>
        Elements.select(item, { reveal: true }),
      );
      crumbsEl.append(button);
    }
    crumbsEl.scrollLeft = crumbsEl.scrollWidth;
  }

  /* ----- picking an element on the page ----- */

  function syncInspectMode() {
    const on = picking || aiming;
    if (inspectMode === on) return;
    inspectMode = on;
    cdp
      .send("Overlay.setInspectMode", {
        mode: on ? "searchForNode" : "none",
        highlightConfig: Elements.HIGHLIGHT,
      })
      .catch((error) => {
        if (inspectMode === on) inspectMode = null;
        Console.add({
          level: "warning",
          text: "Overlay.setInspectMode: " + errorText(error),
        });
      });
  }

  function setPicking(on) {
    picking = on;
    for (const button of pickButtons) {
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    }
    syncInspectMode();
  }

  function setAiming(on) {
    aiming = on;
    syncInspectMode();
  }

  function createPickerButton(label) {
    const button = iconButton("cursor-3", label, () => setPicking(!picking));
    button.setAttribute("aria-pressed", String(picking));
    button.classList.toggle("on", picking);
    pickButtons.add(button);
    return button;
  }

  async function onPicked({ backendNodeId }) {
    setPicking(false);
    try {
      const reply = await cdp.send("DOM.pushNodesByBackendIdsToFrontend", {
        backendNodeIds: [backendNodeId],
      });
      Elements.reveal(reply.nodeIds[0]);
    } catch (error) {
      Console.add({
        level: "warning",
        text: "Cannot show that element: " + errorText(error),
      });
    }
  }

  /* ----- search ----- */

  async function runSearch(query, step) {
    if (!query) return;
    try {
      if (!search.id || search.query !== query) {
        if (search.id)
          cdp
            .send("DOM.discardSearchResults", { searchId: search.id })
            .catch(() => {});
        const found = await cdp.send("DOM.performSearch", { query });
        Object.assign(search, {
          id: found.searchId,
          total: found.resultCount,
          at: -1,
          query,
        });
      }
      if (!search.total) return (search.label.textContent = "0");
      search.at = (search.at + step + search.total) % search.total;
      const result = await cdp.send("DOM.getSearchResults", {
        searchId: search.id,
        fromIndex: search.at,
        toIndex: search.at + 1,
      });
      search.label.textContent = search.at + 1 + "/" + search.total;
      return Elements.reveal(result.nodeIds[0]);
    } catch (error) {
      search.label.textContent = "";
      return undefined;
    }
  }

  /* ----- editing ----- */

  function inlineEdit(span, initial, commit) {
    const input = h("input", "dt-inline");
    input.value = initial;
    input.style.width = Math.max(4, Math.min(initial.length + 2, 60)) + "ch";
    span.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      if (apply && input.value !== initial) commit(input.value);
      input.replaceWith(span);
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") finish(true);
      else if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(false));
  }

  function edit(event, node) {
    if (!node) return;
    const target = event.target;
    const attr = target.closest(".dt-attr");
    if (attr && target.closest(".dt-av")) {
      const name = attr.dataset.name;
      const current =
        (node.attrs.find((pair) => pair[0] === name) || [])[1] || "";
      inlineEdit(target.closest(".dt-av"), current, (value) =>
        call("DOM.setAttributeValue", { nodeId: node.id, name, value }),
      );
    } else if (target.closest(".dt-text")) {
      const textNode =
        node.type === 3
          ? node
          : node.kids && node.kids.find((k) => k.type === 3);
      if (!textNode) return;
      inlineEdit(target.closest(".dt-text"), textNode.value, (value) =>
        call("DOM.setNodeValue", { nodeId: textNode.id, value }),
      );
    } else if (!target.closest(".dt-arrow")) {
      Elements.toggle(node);
    }
  }

  function remove(node) {
    if (node && node.type === 1 && node.parent)
      call("DOM.removeNode", { nodeId: node.id });
  }

  /** A small dialog asking for text; `onOk` gets what was typed. */
  function ask(title, initial, multiline, onOk) {
    const shade = h("div", "dt-modal");
    const box = h("div", "dt-modal-box");
    const field = h(multiline ? "textarea" : "input", "dt-modal-field");
    field.value = initial;
    field.spellcheck = false;
    const ok = h("button", "dt-btn primary", "Apply");
    const cancel = h("button", "dt-btn", "Cancel");
    ok.type = cancel.type = "button";
    const close = () => shade.remove();
    ok.addEventListener("click", () => {
      onOk(field.value);
      close();
    });
    cancel.addEventListener("click", close);
    shade.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close();
      else if (event.key === "Enter" && (!multiline || event.ctrlKey))
        ok.click();
    });
    const buttons = h("div", "dt-modal-buttons");
    buttons.append(cancel, ok);
    box.append(h("div", "dt-modal-title", title), field, buttons);
    shade.append(box);
    document.body.append(shade);
    field.focus();
  }

  /* ----- right-click menu ----- */

  function closeMenu() {
    if (menuEl) menuEl.remove();
    menuEl = null;
  }

  function toggleForced(node, state) {
    const set = forced.get(node.id) || new Set();
    if (set.has(state)) set.delete(state);
    else set.add(state);
    forced.set(node.id, set);
    call("CSS.forcePseudoState", {
      nodeId: node.id,
      forcedPseudoClasses: [...set].map((s) => s.slice(1)),
    });
    Styles.refresh();
  }

  function menu(node, x, y) {
    closeMenu();
    const isElement = node.type === 1;
    const items = [
      [
        "Add attribute",
        isElement,
        () =>
          ask("Add attribute", 'name=""', false, (text) =>
            call("DOM.setAttributesAsText", { nodeId: node.id, text }),
          ),
      ],
      [
        "Edit as HTML",
        isElement,
        async () => {
          const reply = await cdp.send("DOM.getOuterHTML", { nodeId: node.id });
          ask("Edit as HTML", reply.outerHTML, true, (outerHTML) =>
            call("DOM.setOuterHTML", { nodeId: node.id, outerHTML }),
          );
        },
      ],
      [
        "Copy outerHTML",
        isElement,
        async () => {
          copyText(
            (await cdp.send("DOM.getOuterHTML", { nodeId: node.id })).outerHTML,
          );
        },
      ],
      ["Copy selector", isElement && !node.pseudo, () => copySelector(node)],
      [
        "Scroll into view",
        isElement,
        () => call("DOM.scrollIntoViewIfNeeded", { nodeId: node.id }),
      ],
      ["Delete element", isElement && !!node.parent, () => remove(node)],
      ...FORCED_STATES.map((state) => [
        (forced.get(node.id) || new Set()).has(state)
          ? "✓ Force " + state
          : "Force " + state,
        isElement,
        () => toggleForced(node, state),
      ]),
    ];
    menuEl = h("div", "dt-menu");
    menuEl.setAttribute("role", "menu");
    for (const [label, enabled, run] of items) {
      const item = h("button", "dt-menu-item", label);
      item.type = "button";
      item.disabled = !enabled;
      item.addEventListener("click", () => {
        closeMenu();
        Promise.resolve(run()).catch((error) =>
          Console.add({ level: "warning", text: errorText(error) }),
        );
      });
      menuEl.append(item);
    }
    document.body.append(menuEl);
    const box = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.max(0, Math.min(x, innerWidth - box.width)) + "px";
    menuEl.style.top =
      Math.max(0, Math.min(y, innerHeight - box.height)) + "px";
    menuEl.querySelector("button:not(:disabled)")?.focus();
  }

  function build(toolbar, crumbsContainer) {
    crumbsEl = crumbsContainer;
    pickButton = createPickerButton(
      "Pick an element on the page (Ctrl+Shift+C)",
    );
    const box = h("input", "dt-filter");
    box.type = "search";
    box.placeholder = "Find by text, selector or XPath";
    box.setAttribute("aria-label", "Search the DOM");
    search.label = h("span", "dt-dim dt-search-n");
    box.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter")
        runSearch(box.value.trim(), event.shiftKey ? -1 : 1);
    });
    box.addEventListener("input", () => {
      search.label.textContent = "";
    });
    toolbar.append(pickButton, box, search.label);
    cdp.on("Overlay.inspectNodeRequested", onPicked);
    document.addEventListener("mousedown", (event) => {
      if (menuEl && !menuEl.contains(event.target)) closeMenu();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeMenu();
        if (picking) setPicking(false);
      } else if (
        event.ctrlKey &&
        event.shiftKey &&
        event.key.toLowerCase() === "c"
      ) {
        event.preventDefault();
        DT.showTab("elements");
        setPicking(!picking);
      }
    });
    return box;
  }

  return {
    build,
    crumbs,
    edit,
    remove,
    menu,
    copySelector,
    createPickerButton,
    setAiming,
  };
})();
