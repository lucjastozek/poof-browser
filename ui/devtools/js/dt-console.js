/* DevTools panel: the Console tab: messages from the page (console calls, uncaught errors,
   browser warnings), filters, and the list. The input line is in dt-console-input.js. */
"use strict";

const Console = (() => {
  const MESSAGES_MAX = 3000;
  const LEVELS = [
    ["error", "Errors"],
    ["warning", "Warnings"],
    ["info", "Info"],
    ["log", "Logs"],
    ["debug", "Debug"],
  ];
  const API_LEVEL = {
    error: "error",
    assert: "error",
    warning: "warning",
    info: "info",
    debug: "debug",
  };

  const messages = [];
  const shown = Object.fromEntries(LEVELS.map(([level]) => [level, true]));
  const counts = Object.fromEntries(LEVELS.map(([level]) => [level, 0]));
  const chips = {};
  let preserve = false;
  let filter = "";
  let indent = 0;
  let list;
  let pending = [];

  const textOf = (args) => args.map((arg) => summaryText(arg)).join(" ");

  /** Console format specifiers (`%s`, `%d`, `%o`, `%c`...) in a first string argument. */
  function formatArgs(args) {
    const nodes = [];
    let rest = args;
    if (
      args.length &&
      args[0].type === "string" &&
      /%[sdifoOjc%]/.test(args[0].value)
    ) {
      rest = args.slice(1);
      let text = "";
      for (const part of args[0].value.split(/(%[sdifoOjc%])/)) {
        const spec = /^%([sdifoOjc%])$/.exec(part);
        if (!spec) {
          text += part;
        } else if (spec[1] === "%") {
          text += "%";
        } else if (!rest.length) {
          text += part;
        } else {
          const arg = rest.shift();
          if ("sdif".includes(spec[1]))
            text += formatNumberOrString(spec[1], arg);
          else if (spec[1] !== "c") {
            if (text) nodes.push(document.createTextNode(text));
            text = "";
            nodes.push(valueTree(arg));
          }
        }
      }
      if (text) nodes.push(document.createTextNode(text));
    }
    for (const arg of rest) nodes.push(valueTree(arg, null));
    return nodes;
  }

  function formatNumberOrString(spec, arg) {
    if (spec === "s")
      return arg.type === "string" ? arg.value : summaryText(arg);
    const number = arg.type === "number" ? arg.value : Number.NaN;
    if (spec === "f") return String(number);
    return Number.isNaN(number) ? "NaN" : String(Math.trunc(number));
  }

  function stackEl(stack) {
    const box = h("div", "dt-stack");
    for (const frame of stack.callFrames || []) {
      const line = h("div", "dt-stack-line");
      line.append(
        h("span", "dt-dim", "at "),
        document.createTextNode(frame.functionName || "(anonymous)"),
      );
      line.append(sourceLink(frame.url, frame.lineNumber, frame.columnNumber));
      box.append(line);
    }
    return box;
  }

  function sourceLink(url, line, column) {
    if (!url) return document.createTextNode("");
    const link = h(
      "a",
      "dt-src",
      " " + (url.split("/").pop() || url) + ":" + (line + 1),
    );
    link.title = url + ":" + (line + 1) + ":" + (column + 1);
    link.href = "#";
    link.addEventListener("click", (event) => {
      event.preventDefault();
      DT.openSource(url, line + 1, column + 1);
    });
    return link;
  }

  function buildRow(entry) {
    const row = h(
      "div",
      "dt-msg lv-" + entry.level + (entry.kind ? " " + entry.kind : ""),
    );
    row.style.setProperty("--dt-depth", entry.depth);
    const badge = h("span", "dt-count");
    badge.hidden = true;
    const body = h("div", "dt-msg-body");
    if (entry.args) body.append(...formatArgs(entry.args));
    else body.append(document.createTextNode(entry.text));
    row.append(badge, body);
    if (entry.url)
      row.append(sourceLink(entry.url, entry.line || 0, entry.column || 0));
    if (
      entry.stack &&
      entry.stack.callFrames &&
      entry.stack.callFrames.length
    ) {
      const toggle = h("button", "dt-link", "stack");
      toggle.type = "button";
      let box = null;
      toggle.addEventListener("click", () => {
        if (box) {
          box.remove();
          box = null;
        } else {
          box = stackEl(entry.stack);
          row.append(box);
        }
      });
      body.append(document.createTextNode(" "), toggle);
    }
    return { row, badge };
  }

  function matches(entry) {
    if (
      !shown[entry.level] &&
      entry.kind !== "dt-input" &&
      entry.kind !== "dt-result"
    )
      return false;
    return !filter || entry.text.toLowerCase().includes(filter);
  }

  function applyFilters() {
    for (const entry of messages)
      if (entry.el) entry.el.hidden = !matches(entry);
  }

  function updateChips() {
    for (const [level] of LEVELS) {
      const count = counts[level];
      chips[level].querySelector(".dt-chip-n").textContent = count
        ? String(count)
        : "";
    }
  }

  const flush = perFrame(() => {
    const atBottom =
      list.scrollHeight - list.scrollTop - list.clientHeight < 24;
    for (const entry of pending) {
      const last = messages[messages.length - 1];
      if (
        last &&
        !entry.kind &&
        last.key === entry.key &&
        last.depth === entry.depth
      ) {
        last.count += 1;
        last.badge.hidden = false;
        last.badge.textContent = String(last.count);
        continue;
      }
      const { row, badge } = buildRow(entry);
      entry.el = row;
      entry.badge = badge;
      row.hidden = !matches(entry);
      list.append(row);
      messages.push(entry);
      if (messages.length > MESSAGES_MAX) messages.shift().el.remove();
    }
    pending = [];
    updateChips();
    if (atBottom) list.scrollTop = list.scrollHeight;
  });

  /** Adds a message. `entry` has `level`, and `args` (protocol objects) or `text`. */
  function add(entry) {
    entry.text = entry.text != null ? entry.text : textOf(entry.args || []);
    entry.depth = indent;
    entry.count = 1;
    entry.key = [entry.level, entry.text, entry.url, entry.line].join("\u0000");
    if (counts[entry.level] != null && !entry.kind) counts[entry.level] += 1;
    pending.push(entry);
    flush();
  }

  function clear() {
    messages.length = 0;
    pending = [];
    list.textContent = "";
    for (const [level] of LEVELS) counts[level] = 0;
    indent = 0;
    updateChips();
    cdp
      .send("Runtime.releaseObjectGroup", { objectGroup: "console" })
      .catch(() => {});
  }

  function onApiCall(event) {
    if (Lens.isMessage(event)) return undefined;
    const args = event.args || [];
    if (event.type === "clear") return clear();
    if (event.type === "endGroup") {
      indent = Math.max(0, indent - 1);
      return undefined;
    }
    const frame =
      event.stackTrace &&
      event.stackTrace.callFrames &&
      event.stackTrace.callFrames[0];
    const entry = {
      level: API_LEVEL[event.type] || "log",
      args:
        event.type === "assert"
          ? [{ type: "string", value: "Assertion failed:" }, ...args]
          : args,
      url: frame && frame.url,
      line: frame && frame.lineNumber,
      column: frame && frame.columnNumber,
      stack:
        event.type === "error" || event.type === "trace"
          ? event.stackTrace
          : null,
    };
    if (event.type === "startGroup" || event.type === "startGroupCollapsed") {
      entry.kind = "dt-group";
      add(entry);
      indent += 1;
      return undefined;
    }
    add(entry);
    return undefined;
  }

  function onException(event) {
    const details = event.exceptionDetails || {};
    const exception = details.exception;
    const text =
      (exception && exception.description) ||
      (details.text || "Error") +
        (exception && exception.value ? " " + exception.value : "");
    add({
      level: "error",
      text: /^Uncaught/.test(text) ? text : "Uncaught " + text,
      url: details.url,
      line: details.lineNumber,
      column: details.columnNumber,
      stack: details.stackTrace,
    });
  }

  function onLogEntry(event) {
    const entry = event.entry || {};
    const level = entry.level === "verbose" ? "debug" : entry.level || "info";
    add({
      level,
      text: entry.text || "",
      url: entry.url,
      line: entry.lineNumber || 0,
    });
  }

  /** The result of the line the user typed. */
  function addResult(result, details) {
    if (details) {
      const exception = details.exception;
      add({
        level: "error",
        kind: "dt-result",
        text: (exception && exception.description) || details.text || "Error",
      });
    } else {
      add({ level: "log", kind: "dt-result", args: [result] });
    }
  }

  const addInput = (code) =>
    add({ level: "log", kind: "dt-input", text: code });

  function build(root) {
    const bar = h("div", "dt-toolbar");
    bar.append(iconButton("delete-2", "Clear console (Ctrl+L)", clear));
    const search = h("input", "dt-filter");
    search.type = "search";
    search.placeholder = "Filter";
    search.setAttribute("aria-label", "Filter messages");
    search.addEventListener("input", () => {
      filter = search.value.trim().toLowerCase();
      applyFilters();
    });
    bar.append(search);
    for (const [level, label] of LEVELS) {
      const chip = h("button", "dt-chip lv-" + level + " on");
      chip.type = "button";
      chip.setAttribute("aria-pressed", "true");
      chip.append(document.createTextNode(label + " "), h("span", "dt-chip-n"));
      chip.addEventListener("click", () => {
        shown[level] = !shown[level];
        chip.classList.toggle("on", shown[level]);
        chip.setAttribute("aria-pressed", String(shown[level]));
        applyFilters();
      });
      chips[level] = chip;
      bar.append(chip);
    }
    const keep = h("label", "dt-check");
    const box = h("input");
    box.type = "checkbox";
    box.addEventListener("change", () => (preserve = box.checked));
    keep.append(box, document.createTextNode(" Preserve log"));
    bar.append(keep);
    list = h("div", "dt-msgs");
    list.setAttribute("role", "log");
    list.setAttribute("aria-live", "off");
    root.append(bar, list);
  }

  function init(root) {
    build(root);
    cdp.on("Runtime.consoleAPICalled", onApiCall);
    cdp.on("Runtime.exceptionThrown", onException);
    cdp.on("Log.entryAdded", onLogEntry);
    cdp.on("Runtime.executionContextsCleared", () => {
      if (!preserve) clear();
    });
  }

  return { init, add, clear, addInput, addResult };
})();
