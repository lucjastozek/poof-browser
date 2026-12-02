/* DevTools panel: the Styles pane's rules: which CSS rules apply to the selected element, with
   properties that can be switched off, edited and added. */
"use strict";

const StyleRules = (() => {
  const sheets = new Map();

  cdp.on("CSS.styleSheetAdded", ({ header }) =>
    sheets.set(header.styleSheetId, header),
  );
  cdp.on("CSS.styleSheetRemoved", ({ styleSheetId }) =>
    sheets.delete(styleSheetId),
  );

  const propText = (prop) => {
    const text =
      prop.name +
      ": " +
      prop.value +
      (prop.important ? " !important" : "") +
      ";";
    return prop.disabled ? "/* " + text + " */" : text;
  };

  /** Writes a rule's declarations back to the page. */
  function save(node, style, props, refresh) {
    const text = props.map(propText).join("\n");
    const done = () => refresh();
    const failed = (error) => {
      Console.add({
        level: "warning",
        text: "Cannot change the style: " + errorText(error),
      });
      refresh();
    };
    if (style.styleSheetId && style.range) {
      cdp
        .send("CSS.setStyleTexts", {
          edits: [
            { styleSheetId: style.styleSheetId, range: style.range, text },
          ],
        })
        .then(done, failed);
    } else {
      cdp
        .send("DOM.setAttributeValue", {
          nodeId: node.id,
          name: "style",
          value: text,
        })
        .then(done, failed);
    }
  }

  function sourceLabel(rule) {
    if (rule.origin === "user-agent") return "user agent stylesheet";
    const header = sheets.get(rule.style.styleSheetId);
    const name =
      header && header.sourceURL
        ? header.sourceURL.split("/").pop()
        : "<style>";
    const line = rule.style.range ? ":" + (rule.style.range.startLine + 1) : "";
    return name + line;
  }

  function inlineEdit(span, initial, commit) {
    const input = h("input", "dt-inline");
    input.value = initial;
    input.style.width = Math.max(4, Math.min(initial.length + 2, 50)) + "ch";
    span.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      if (apply) commit(input.value.trim());
      else input.replaceWith(span);
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") finish(true);
      else if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(false));
  }

  function propertyRow(node, style, props, prop, overridden, refresh) {
    const row = h(
      "div",
      "dt-prop" + (overridden ? " over" : "") + (prop.disabled ? " off" : ""),
    );
    const check = h("input", "dt-prop-check");
    check.type = "checkbox";
    check.checked = !prop.disabled;
    check.setAttribute("aria-label", "Enable " + prop.name);
    check.addEventListener("change", () => {
      prop.disabled = !check.checked;
      save(node, style, props, refresh);
    });
    const name = h("span", "dt-pn", prop.name);
    const value = h(
      "span",
      "dt-pv",
      prop.value + (prop.important ? " !important" : ""),
    );
    if (style.cssText !== undefined || style.range || !style.styleSheetId) {
      value.addEventListener("click", () =>
        inlineEdit(
          value,
          prop.value + (prop.important ? " !important" : ""),
          (text) => {
            prop.important = /\s*!important\s*$/.test(text);
            prop.value = text.replace(/\s*!important\s*$/, "");
            save(node, style, props, refresh);
          },
        ),
      );
    }
    row.append(
      check,
      name,
      h("span", "dt-colon", ": "),
      value,
      h("span", "dt-colon", ";"),
    );
    return row;
  }

  function block(node, title, source, style, seen, refresh, dim) {
    const props = (style.cssProperties || []).filter((p) => !p.implicit);
    const box = h("div", "dt-rule" + (dim ? " ua" : ""));
    const head = h("div", "dt-rule-head");
    head.append(h("span", "dt-sel", title), h("span", "dt-rule-src", source));
    box.append(head);
    const editable = !dim;
    for (const prop of props) {
      const used = seen.get(prop.name);
      const overridden =
        !prop.disabled && !!used && (used.important || !prop.important);
      if (!prop.disabled && (!used || (prop.important && !used.important)))
        seen.set(prop.name, prop);
      box.append(
        editable
          ? propertyRow(node, style, props, prop, overridden, refresh)
          : staticRow(prop, overridden),
      );
    }
    if (editable) {
      const add = h("button", "dt-prop-add", "+");
      add.type = "button";
      add.title = "Add a property";
      add.setAttribute("aria-label", "Add a property");
      add.addEventListener("click", () =>
        inlineEdit(add, "", (text) => {
          const at = text.indexOf(":");
          if (at < 1) return refresh();
          props.push({
            name: text.slice(0, at).trim(),
            value: text
              .slice(at + 1)
              .replace(/;\s*$/, "")
              .trim(),
          });
          return save(node, style, props, refresh);
        }),
      );
      box.append(add);
    }
    return box;
  }

  function staticRow(prop, overridden) {
    const row = h("div", "dt-prop" + (overridden ? " over" : ""));
    row.append(
      h("span", "dt-pn", prop.name),
      h("span", "dt-colon", ": "),
      h("span", "dt-pv", prop.value + ";"),
    );
    return row;
  }

  /** Fills `into` with the rules from a `CSS.getMatchedStylesForNode` reply. */
  function render(into, node, matched, refresh) {
    const seen = new Map();
    if (matched.inlineStyle) {
      into.append(
        block(
          node,
          "element.style",
          "",
          matched.inlineStyle,
          seen,
          refresh,
          false,
        ),
      );
    }
    for (const entry of [...(matched.matchedCSSRules || [])].reverse()) {
      const rule = entry.rule;
      const dim = rule.origin === "user-agent";
      into.append(
        block(
          node,
          rule.selectorList.text,
          sourceLabel(rule),
          rule.style,
          seen,
          refresh,
          dim,
        ),
      );
    }
    for (const pseudo of matched.pseudoElements || []) {
      for (const entry of [...pseudo.matches].reverse()) {
        const label =
          "::" + pseudo.pseudoType + "  " + entry.rule.selectorList.text;
        into.append(
          block(
            node,
            label,
            sourceLabel(entry.rule),
            entry.rule.style,
            seen,
            refresh,
            false,
          ),
        );
      }
    }
    let parent = node.parent;
    for (const inherited of matched.inherited || []) {
      const from = parent && parent.local ? parent.local : "parent";
      const rules = (inherited.matchedCSSRules || []).filter(
        (e) => e.rule.origin !== "user-agent",
      );
      if (rules.length)
        into.append(h("div", "dt-inherited", "Inherited from " + from));
      for (const entry of [...rules].reverse()) {
        into.append(
          block(
            node,
            entry.rule.selectorList.text,
            sourceLabel(entry.rule),
            entry.rule.style,
            new Map(),
            refresh,
            true,
          ),
        );
      }
      parent = parent && parent.parent;
    }
    if (!into.childNodes.length)
      into.append(h("div", "dt-empty", "No styles apply"));
  }

  return { render };
})();
