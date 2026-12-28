/* DevTools panel: changing the Elements tree: double-click to edit an attribute or text, Delete,
   copy a selector, and the right-click menu. */
"use strict";

const ElementsMenu = (() => {
  const FORCED_STATES = [
    ":hover",
    ":active",
    ":focus",
    ":focus-within",
    ":visited",
  ];
  const forced = new Map();
  let menuEl = null;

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

  /** Edits a value in place and calls `commit` only when it changed. */
  const editValue = (span, initial, commit) =>
    inlineEdit(span, initial, 60, (value, restore) => {
      if (value !== initial) commit(value);
      restore();
    });

  function edit(event, node) {
    if (!node) return;
    const target = event.target;
    const attr = target.closest(".dt-attr");
    if (attr && target.closest(".dt-av")) {
      const name = attr.dataset.name;
      const current =
        (node.attrs.find((pair) => pair[0] === name) || [])[1] || "";
      editValue(target.closest(".dt-av"), current, (value) =>
        call("DOM.setAttributeValue", { nodeId: node.id, name, value }),
      );
    } else if (target.closest(".dt-text")) {
      const textNode =
        node.type === 3
          ? node
          : node.kids && node.kids.find((k) => k.type === 3);
      if (!textNode) return;
      editValue(target.closest(".dt-text"), textNode.value, (value) =>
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
    const ok = textButton("Apply", "primary");
    const cancel = textButton("Cancel", "");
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

  return {
    edit,
    remove,
    menu,
    close: closeMenu,
    closeOutside(target) {
      if (menuEl && !menuEl.contains(target)) closeMenu();
    },
  };
})();
