/* DevTools panel: the Styles pane's rules: which CSS rules apply to the selected element, with
   properties that can be switched off, edited and added. */
"use strict";

const StyleRules = (() => {
  const sheets = new Map();
  /** Writes in flight. While one is, the page's answer is still old, so nothing else is written. */
  let writes = 0;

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

  /**
   * A rule can be written back only where the page tells us where its text is: a stylesheet and
   * a range in it. The element's own `style` attribute is the one other place (`inline`).
   */
  const writable = (style, inline) =>
    inline || !!(style.styleSheetId && style.range);

  /** Writes a rule's declarations back to the page, then shows what the page now holds. */
  function save(target, props) {
    const { node, style, refresh } = target;
    if (writes) {
      Console.add({
        level: "warning",
        text: "Wait for the last style change to finish.",
      });
      return refresh();
    }
    const text = props.map(propText).join("\n");
    const done = () => {
      writes -= 1;
      refresh();
    };
    const failed = (error) => {
      writes -= 1;
      Console.add({
        level: "warning",
        text: "Cannot change the style: " + errorText(error),
      });
      refresh();
    };
    const call =
      style.styleSheetId && style.range
        ? cdp.send("CSS.setStyleTexts", {
            edits: [
              { styleSheetId: style.styleSheetId, range: style.range, text },
            ],
          })
        : cdp.send("DOM.setAttributeValue", {
            nodeId: node.id,
            name: "style",
            value: text,
          });
    writes += 1;
    call.then(done, failed);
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

  function propertyRow(target, props, prop, overridden) {
    const row = h(
      "div",
      "dt-prop" + (overridden ? " over" : "") + (prop.disabled ? " off" : ""),
    );
    const check = h("input", "dt-prop-check");
    check.type = "checkbox";
    check.checked = !prop.disabled;
    check.disabled = !target.writable;
    check.setAttribute("aria-label", "Enable " + prop.name);
    check.addEventListener("change", () => {
      prop.disabled = !check.checked;
      save(target, props);
    });
    const name = h("span", "dt-pn", prop.name);
    const value = h(
      "span",
      "dt-pv",
      prop.value + (prop.important ? " !important" : ""),
    );
    if (target.writable) {
      value.addEventListener("click", () =>
        inlineEdit(
          value,
          prop.value + (prop.important ? " !important" : ""),
          (text) => {
            prop.important = /\s*!important\s*$/.test(text);
            prop.value = text.replace(/\s*!important\s*$/, "");
            save(target, props);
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

  function addButton(target, props) {
    const add = h("button", "dt-prop-add", "+");
    add.type = "button";
    add.title = "Add a property";
    add.setAttribute("aria-label", "Add a property");
    add.addEventListener("click", () =>
      inlineEdit(add, "", (text) => {
        const at = text.indexOf(":");
        if (at < 1) return target.refresh();
        props.push({
          name: text.slice(0, at).trim(),
          value: text
            .slice(at + 1)
            .replace(/;\s*$/, "")
            .trim(),
        });
        return save(target, props);
      }),
    );
    return add;
  }

  function block(node, title, source, style, seen, refresh, dim, inline) {
    const props = (style.cssProperties || []).filter((p) => !p.implicit);
    const box = h("div", "dt-rule" + (dim ? " ua" : ""));
    const head = h("div", "dt-rule-head");
    head.append(h("span", "dt-sel", title), h("span", "dt-rule-src", source));
    box.append(head);
    const target = {
      node,
      style,
      refresh,
      inline,
      writable: !dim && writable(style, inline),
    };
    for (const prop of props) {
      const used = seen.get(prop.name);
      const overridden =
        !prop.disabled && !!used && (used.important || !prop.important);
      if (!prop.disabled && (!used || (prop.important && !used.important)))
        seen.set(prop.name, prop);
      box.append(
        dim
          ? staticRow(prop, overridden)
          : propertyRow(target, props, prop, overridden),
      );
    }
    if (target.writable) box.append(addButton(target, props));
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
          true,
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
          false,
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
            false,
          ),
        );
      }
      parent = parent && parent.parent;
    }
    if (!into.childNodes.length)
      into.append(h("div", "dt-empty", "No styles apply"));
  }

  const mapSources = new Map();

  /** The source files an inline source map names (empty when the map is not inline). */
  function sheetSources(id) {
    if (mapSources.has(id)) return mapSources.get(id);
    let out = [];
    const url = (sheets.get(id) || {}).sourceMapURL || "";
    try {
      let json = "";
      const marker = ";base64,";
      if (url.startsWith("data:") && url.includes(marker)) {
        const bytes = Uint8Array.from(
          atob(url.slice(url.indexOf(marker) + marker.length)),
          (c) => c.charCodeAt(0),
        );
        json = new TextDecoder().decode(bytes);
      } else if (url.startsWith("data:") && url.includes(",")) {
        json = decodeURIComponent(url.slice(url.indexOf(",") + 1));
      }
      if (json) {
        const map = JSON.parse(json);
        const root = typeof map.sourceRoot === "string" ? map.sourceRoot : "";
        const list = Array.isArray(map.sources) ? map.sources : [];
        out = list
          .filter((x) => typeof x === "string" && x.length <= 400)
          .slice(0, 30)
          .map((x) => root + x);
      }
    } catch (error) {
      out = [];
    }
    mapSources.set(id, out);
    return out;
  }

  return {
    render,
    busy: () => writes > 0,
    sheetSources,
    /** The address a stylesheet was loaded from ("" for a <style> element). */
    sheetUrl: (id) => (sheets.get(id) || {}).sourceURL || "",
    /** The addresses of the page's stylesheets (to tell which project serves the page). */
    sheetUrls: () =>
      [...sheets.values()].map((header) => header.sourceURL).filter(Boolean),
  };
})();
