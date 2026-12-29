/* DevTools panel: the code side of the Design tab: the stylesheet rule each change belongs in, a
   selector for the element, and the CSS text shown and copied. */
"use strict";

const DesignCode = (() => {
  const M = DesignModel;
  const attrOf = (n, name) =>
    (n.attrs.find((pair) => pair[0] === name) || [0, ""])[1];

  function nameOf(n) {
    const id = attrOf(n, "id");
    const classes = attrOf(n, "class").split(/\s+/).filter(Boolean).slice(0, 3);
    return (
      n.local + (id ? "#" + id : "") + classes.map((c) => "." + c).join("")
    );
  }

  /** The matched stylesheet rule that sets `prop`, or the best rule to add it to. */
  function ruleFor(rules, prop) {
    const names = prop === "background-color" ? [prop, "background"] : [prop];
    for (let i = rules.length - 1; i >= 0; i--) {
      const hit = rules[i].rule.style.cssProperties.find(
        (p) => names.includes(p.name) && !p.disabled && !p.implicit && p.value,
      );
      if (hit) return { entry: rules[i], name: hit.name, value: hit.value };
    }
    const withClass = rules.filter((r) =>
      r.rule.selectorList.text.includes("."),
    );
    const pick = withClass[withClass.length - 1] || rules[rules.length - 1];
    return pick ? { entry: pick, name: prop, value: "" } : null;
  }

  /** The changes grouped by the stylesheet rule they belong in. */
  function collect(matched, items) {
    const groups = new Map();
    let unmapped = 0;
    const rules = ((matched && matched.matchedCSSRules) || []).filter(
      (r) =>
        r.rule.origin === "regular" &&
        r.rule.style.styleSheetId &&
        r.rule.style.range,
    );
    for (const [prop, item] of items) {
      const hit = ruleFor(rules, prop);
      if (!hit) {
        unmapped += 1;
        continue;
      }
      const name =
        hit.name === "background" && !M.parseColor(hit.value)
          ? "background-color"
          : hit.name;
      const style = hit.entry.rule.style;
      const selector = hit.entry.rule.selectorList.text;
      const rule = hit.entry.rule;
      const media = !!(
        (rule.media && rule.media.length) ||
        rule.supports ||
        (rule.containerQueries && rule.containerQueries.length) ||
        (rule.layers && rule.layers.length)
      );
      const key =
        style.styleSheetId +
        ":" +
        selector +
        ":" +
        style.range.startLine +
        ":" +
        media;
      if (!groups.has(key))
        groups.set(key, {
          selector,
          sheet: StyleRules.sheetUrl(style.styleSheetId),
          sources: StyleRules.sheetSources(style.styleSheetId),
          line: style.range.startLine,
          media,
          props: [],
        });
      groups.get(key).props.push([name, item.after]);
    }
    return { rules: [...groups.values()], unmapped };
  }

  const count = async (selector) => {
    const code =
      "(()=>{try{return document.querySelectorAll(" +
      JSON.stringify(selector) +
      ").length}catch(e){return -1}})()";
    const reply = await cdp.send("Runtime.evaluate", {
      expression: code,
      returnByValue: true,
    });
    return reply.result ? reply.result.value : -1;
  };

  /** A selector that matches this element only, built from ids, classes and parents. */
  async function uniqueSelector(node) {
    const parts = [];
    for (
      let at = node;
      at && at.type === 1 && at.local !== "html";
      at = at.parent
    ) {
      const id = attrOf(at, "id");
      if (/^[A-Za-z][\w-]*$/.test(id)) {
        parts.unshift("#" + id);
        break;
      }
      const classes = attrOf(at, "class")
        .split(/\s+/)
        .filter((c) => /^[A-Za-z_-][\w-]*$/.test(c))
        .slice(0, 2);
      parts.unshift(at.local + classes.map((c) => "." + c).join(""));
      if ((await count(parts.join(" > "))) === 1 || parts.length >= 5) break;
    }
    return parts.join(" > ");
  }

  function plainChanges(set) {
    return [...set.items].map(([prop, item]) => ({
      label: M.label(prop),
      css: prop,
      before: item.before,
      after: item.after,
    }));
  }

  /** The code view: the changes as the CSS rules they belong in, or as one block. */
  function codeView(node, set, matched) {
    const box = h("div", "dt-d-codebox");
    if (!set || !set.size) {
      box.append(
        h("div", "dt-empty", "Change something and its code shows here."),
      );
      return box;
    }
    const { rules } = collect(matched, set.items);
    const text = rules.length
      ? rules.map((r) => M.cssBlock(r.selector, r.props)).join("\n\n")
      : set.asCss(nameOf(node));
    const copy = h("button", "dt-btn", "Copy");
    copy.type = "button";
    copy.addEventListener("click", () => copyText(text));
    box.append(h("pre", "dt-d-code", text), copy);
    return box;
  }

  return {
    attrOf,
    nameOf,
    collect,
    count,
    uniqueSelector,
    plainChanges,
    codeView,
  };
})();
