/* DevTools panel: the Console's input line: run code in the page, history, and completion. */
"use strict";

const ConsoleInput = (() => {
  const HISTORY_MAX = 200;
  const SUGGESTIONS_MAX = 40;
  const history = [];
  let historyAt = 0;
  let field;
  let popup;
  let items = [];
  let selected = 0;
  let completeToken = 0;

  async function run(code) {
    Console.addInput(code);
    try {
      const reply = await cdp.send("Runtime.evaluate", {
        expression: code,
        objectGroup: "console",
        includeCommandLineAPI: true,
        generatePreview: true,
        userGesture: true,
        awaitPromise: true,
        replMode: true,
      });
      Console.addResult(reply.result, reply.exceptionDetails);
    } catch (error) {
      Console.add({
        level: "error",
        kind: "dt-result",
        text: errorText(error),
      });
    }
  }

  function resize() {
    field.style.height = "auto";
    field.style.height = Math.min(field.scrollHeight, 160) + "px";
  }

  function submit() {
    const code = field.value;
    if (!code.trim()) return;
    if (history[history.length - 1] !== code) history.push(code);
    if (history.length > HISTORY_MAX) history.shift();
    historyAt = history.length;
    field.value = "";
    resize();
    hidePopup();
    run(code);
  }

  function step(direction) {
    const target = historyAt + direction;
    if (target < 0 || target > history.length) return;
    historyAt = target;
    field.value = history[target] || "";
    resize();
    field.setSelectionRange(field.value.length, field.value.length);
  }

  /* ----- completion ----- */

  const OWN_AND_INHERITED = `function () {
    const names = new Set();
    let object = this;
    for (let depth = 0; object != null && depth < 6; depth++) {
      for (const name of Object.getOwnPropertyNames(object)) names.add(name);
      object = Object.getPrototypeOf(object);
    }
    return [...names];
  }`;

  async function propertyNames(base) {
    const evaluated = await cdp.send("Runtime.evaluate", {
      expression: base,
      objectGroup: "console-complete",
      throwOnSideEffect: true,
      timeout: 200,
    });
    if (evaluated.exceptionDetails || !evaluated.result.objectId) return [];
    const reply = await cdp.send("Runtime.callFunctionOn", {
      objectId: evaluated.result.objectId,
      functionDeclaration: OWN_AND_INHERITED,
      returnByValue: true,
      throwOnSideEffect: true,
    });
    return reply.result.value || [];
  }

  async function globalNames() {
    const [lexical, global] = await Promise.all([
      cdp.send("Runtime.globalLexicalScopeNames", {}),
      cdp.send("Runtime.evaluate", {
        expression: "Object.getOwnPropertyNames(globalThis)",
        returnByValue: true,
        throwOnSideEffect: true,
      }),
    ]);
    return [
      ...(lexical.names || []),
      ...((global.result && global.result.value) || []),
    ];
  }

  async function suggest() {
    const before = field.value.slice(0, field.selectionStart);
    const member = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.([\w$]*)$/.exec(
      before,
    );
    const word = /([A-Za-z_$][\w$]*)$/.exec(before);
    if (!member && !word) return hidePopup();
    const token = ++completeToken;
    let names = [];
    let prefix;
    try {
      if (member) {
        prefix = member[2];
        names = await propertyNames(member[1]);
      } else {
        prefix = word[1];
        names = await globalNames();
      }
    } catch (_) {
      return hidePopup();
    }
    if (token !== completeToken) return undefined;
    const found = [...new Set(names)]
      .filter(
        (name) =>
          name.startsWith(prefix) &&
          name !== prefix &&
          /^[A-Za-z_$][\w$]*$/.test(name),
      )
      .sort(
        (a, b) =>
          Number(a[0] === "_") - Number(b[0] === "_") || a.localeCompare(b),
      )
      .slice(0, SUGGESTIONS_MAX);
    items = found.map((name) => ({ name, prefix }));
    selected = 0;
    return showPopup();
  }

  function showPopup() {
    popup.textContent = "";
    popup.hidden = !items.length;
    items.forEach((item, index) => {
      const row = h(
        "div",
        "dt-sugg" + (index === selected ? " on" : ""),
        item.name,
      );
      row.setAttribute("role", "option");
      row.addEventListener("mousedown", (event) => {
        event.preventDefault();
        accept(index);
      });
      popup.append(row);
    });
    const on = popup.querySelector(".on");
    if (on) on.scrollIntoView({ block: "nearest" });
  }

  function hidePopup() {
    completeToken += 1;
    items = [];
    popup.hidden = true;
  }

  function accept(index) {
    const item = items[index];
    if (!item) return;
    const at = field.selectionStart;
    const start = at - item.prefix.length;
    field.value =
      field.value.slice(0, start) + item.name + field.value.slice(at);
    const caret = start + item.name.length;
    field.setSelectionRange(caret, caret);
    hidePopup();
    resize();
  }

  /* ----- the field ----- */

  function onKey(event) {
    const open = !popup.hidden;
    if (open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      selected =
        (selected + (event.key === "ArrowDown" ? 1 : items.length - 1)) %
        items.length;
      return showPopup();
    }
    if (
      open &&
      (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey))
    ) {
      event.preventDefault();
      return accept(selected);
    }
    if (event.key === "Escape") return hidePopup();
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      return submit();
    }
    if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      return suggest();
    }
    if (event.ctrlKey && event.key.toLowerCase() === "l") {
      event.preventDefault();
      return Console.clear();
    }
    const value = field.value;
    const caret = field.selectionStart;
    if (event.key === "ArrowUp" && !value.slice(0, caret).includes("\n")) {
      event.preventDefault();
      return step(-1);
    }
    if (event.key === "ArrowDown" && !value.slice(caret).includes("\n")) {
      event.preventDefault();
      return step(1);
    }
    return undefined;
  }

  function init(root) {
    const bar = h("div", "dt-input");
    bar.append(h("span", "dt-prompt", ">"));
    field = h("textarea", "dt-field");
    field.rows = 1;
    field.spellcheck = false;
    field.setAttribute("aria-label", "Run JavaScript in the page");
    field.placeholder = "Run JavaScript in the page";
    popup = h("div", "dt-suggs");
    popup.hidden = true;
    popup.setAttribute("role", "listbox");
    field.addEventListener("keydown", onKey);
    field.addEventListener("input", () => {
      resize();
      if (/[.\w$]$/.test(field.value.slice(0, field.selectionStart))) suggest();
      else hidePopup();
    });
    field.addEventListener("blur", hidePopup);
    bar.append(field, popup);
    root.append(bar);
  }

  return { init, focus: () => field && field.focus(), run };
})();
