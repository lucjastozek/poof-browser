/* DevTools panel: one console message as a row: console format specifiers, values, the source
   link and the stack. */
"use strict";

const ConsoleRows = (() => {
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

  return { buildRow };
})();
