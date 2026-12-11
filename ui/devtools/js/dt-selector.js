/* DevTools panel: the shortest CSS selector that picks out one element, worked out from the DOM
   model. Pure logic with no protocol calls: the Elements tab asks the page how many elements each
   candidate matches and copies the first that matches only this one. Tested by
   tools/css-selector.test.js. */
"use strict";

const CssSelector = (() => {
  /* The page is asked about at most this many candidates; the shortest come first. */
  const MAX_CANDIDATES = 60;
  const NAME = /^[A-Za-z][\w-]*$/;
  /* Generated class names (CSS modules, styled-components) and state classes (`on`, `open`,
     `is-…`) change or repeat, so a selector built on them stops being right later. */
  const UNSTABLE_CLASS =
    /^(css|sc|jsx|emotion|svelte)-|\d{3,}|^(is|has)-|^(active|open|on|off|hover|focus|selected|disabled|hidden|show|visible|current|checked)$/;

  const attr = (node, name) =>
    ((node.attrs || []).find((pair) => pair[0] === name) || [])[1] || "";

  /** The classes a selector may use: plain names that are neither generated nor state classes. */
  function stableClasses(node) {
    return attr(node, "class")
      .split(/\s+/)
      .filter((c) => NAME.test(c) && c.length < 32 && !UNSTABLE_CLASS.test(c));
  }

  /** The element children of the parent, or just `node` when the parent's children are not loaded. */
  function siblingsOf(node) {
    const kids = node.parent && node.parent.kids;
    const elements = kids ? kids.filter((kid) => kid.type === 1) : [];
    return elements.includes(node) ? elements : [node];
  }

  /** Ways to name an element without its position, most wanted first: id, tag, tag and classes. */
  function namings(node) {
    const named = [];
    const id = attr(node, "id");
    if (NAME.test(id)) named.push({ text: "#" + id, id });
    if (!NAME.test(node.local)) return named;
    const classes = stableClasses(node);
    named.push({ text: node.local, tag: node.local, classes: [] });
    for (let n = 1; n <= Math.min(2, classes.length); n++) {
      const used = classes.slice(0, n);
      const text = node.local + used.map((c) => "." + c).join("");
      named.push({ text, tag: node.local, classes: used });
    }
    return named;
  }

  /** Whether `el` is picked out by a naming (same id, or same tag with the classes). */
  function isNamedBy(el, named) {
    if (named.id !== undefined) return attr(el, "id") === named.id;
    return (
      el.local === named.tag &&
      named.classes.every((c) => stableClasses(el).includes(c))
    );
  }

  /** The position among the siblings: `tag:nth-of-type(n)`, or `*:nth-child(n)` for a tag no selector can name. */
  function positional(node, siblings) {
    if (!NAME.test(node.local))
      return "*:nth-child(" + (siblings.indexOf(node) + 1) + ")";
    const same = siblings.filter((el) => el.local === node.local);
    return node.local + ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
  }

  /** The first naming that picks `node` out of its siblings alone, else its position. */
  function stepOf(node) {
    const siblings = siblingsOf(node);
    const named = namings(node).find(
      (candidate) =>
        siblings.filter((el) => isNamedBy(el, candidate)).length === 1,
    );
    return named ? named.text : positional(node, siblings);
  }

  /** Every text the element can be named by: each naming, then its position. */
  function ownForms(node) {
    const texts = namings(node).map((named) => named.text);
    return [...new Set([...texts, positional(node, siblingsOf(node))])];
  }

  /** The element and its ancestors, from <html> down to `node`. */
  function chainOf(node) {
    const chain = [];
    for (let at = node; at && at.type === 1; at = at.parent) chain.unshift(at);
    return chain;
  }

  /** The candidates for `node` (shortest first) and the full path, which always picks it out. */
  function plan(node) {
    const steps = chainOf(node).map(stepOf);
    const last = steps.length - 1;
    const forms = ownForms(node);
    const found = new Set();
    for (let from = last; from >= 0; from--) {
      const above = steps.slice(from, last);
      for (const form of forms) {
        found.add(above.concat(form).join(" > "));
        if (above.length) found.add(steps[from] + " " + form);
      }
    }
    const candidates = [...found]
      .sort((a, b) => a.length - b.length)
      .slice(0, MAX_CANDIDATES);
    return { candidates, fallback: steps.join(" > ") };
  }

  /** The first candidate the page counts as matching exactly one element; the full path when none does. */
  function pick(result, counts) {
    if (!counts) return result.fallback;
    const at = counts.findIndex((count) => count === 1);
    return at < 0 ? result.fallback : result.candidates[at];
  }

  return { plan, pick };
})();
