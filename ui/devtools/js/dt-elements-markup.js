/* DevTools panel: how one node of the Elements tree is written: start and end tags with their
   attributes, text, comments, and the one-line or broken-up forms of a tag. */
"use strict";

const ElementMarkup = (() => {
  const VOID_TAGS = new Set(
    "area base br col embed hr img input link meta param source track wbr".split(
      " ",
    ),
  );
  const ATTR_CLIP = 300;
  const TEXT_CLIP = 200;
  const INLINE_TEXT_MAX = 80;
  /** Prettier's defaults: a start tag wider than this breaks, one attribute per line. */
  const PRINT_WIDTH = 80;
  const INDENT_COLS = 2;

  const visible = (node) => !(node.type === 3 && !node.value.trim());
  const shownKids = (node) => DomModel.childList(node).filter(visible);
  const tagName = (node) => node.local || node.name.toLowerCase();
  const attrValue = (value) => clip(value, ATTR_CLIP);
  const isVoid = (node) => VOID_TAGS.has(tagName(node));

  /** A start tag wider than PRINT_WIDTH columns at `depth` is broken up. */
  function tagIsBroken(node, depth) {
    if (node.type !== 1) return false;
    let width = depth * INDENT_COLS + 1 + tagName(node).length + 1;
    for (const [name, value] of node.attrs) {
      width +=
        1 + name.length + (value === "" ? 0 : 3 + attrValue(value).length);
    }
    return width > PRINT_WIDTH;
  }

  /** The one short text child an element is drawn with inline, like `<p>text</p>`. */
  function inlineText(node, depth) {
    if (tagIsBroken(node, depth)) return null;
    const kids = node.kids && shownKids(node);
    const only =
      kids && kids.length === 1 && DomModel.childList(node).length === 1
        ? kids[0]
        : null;
    return only && only.type === 3 && only.value.length <= INLINE_TEXT_MAX
      ? only
      : null;
  }

  /** One attribute, `lead` in front of it (a space on a line of its own, nothing when broken). */
  function attrSpan(name, value, lead) {
    const attr = h("span", "dt-attr");
    attr.dataset.name = name;
    attr.append(h("span", "dt-an", lead + name));
    if (value !== "") {
      attr.append(document.createTextNode("="), h("span", "dt-q", '"'));
      attr.append(h("span", "dt-av", attrValue(value)), h("span", "dt-q", '"'));
    }
    return attr;
  }

  function tagText(node, closing) {
    const open = h("span", "dt-tag");
    open.append(
      document.createTextNode(closing ? "</" : "<"),
      h("span", "dt-tn", tagName(node)),
    );
    if (!closing)
      for (const [name, value] of node.attrs)
        open.append(attrSpan(name, value, " "));
    open.append(
      document.createTextNode(!closing && isVoid(node) ? " />" : ">"),
    );
    return open;
  }

  /** A start tag on one line: `<p class="x">text</p>`, or collapsed with `…`. */
  function drawLine(node, row, depth) {
    const text = inlineText(node, depth);
    switch (node.type) {
      case 1:
        row.append(tagText(node, false));
        if (text) {
          row.append(h("span", "dt-text", text.value), tagText(node, true));
        } else if (DomModel.hasChildren(node) && !node.open) {
          row.append(h("span", "dt-dim", "…"), tagText(node, true));
        }
        break;
      case 3:
        row.append(h("span", "dt-text", clip(node.value.trim(), TEXT_CLIP)));
        break;
      case 8:
        row.append(
          h(
            "span",
            "dt-comment",
            "<!-- " + clip(node.value.trim(), TEXT_CLIP) + " -->",
          ),
        );
        break;
      case 10:
        row.append(h("span", "dt-comment", "<!DOCTYPE " + node.name + ">"));
        break;
      case 11:
        row.append(
          h(
            "span",
            "dt-dim",
            "#shadow-root (" + (node.shadowType || "open") + ")",
          ),
        );
        break;
      default:
        row.append(
          h("span", "dt-dim", node.pseudo ? "::" + node.pseudo : node.name),
        );
    }
  }

  /** A broken start tag: `<tag` on the row, one attribute per line, then `>` on its own line. */
  function drawBroken(node, row, attrs) {
    const open = h("span", "dt-tag");
    open.append(
      document.createTextNode("<"),
      h("span", "dt-tn", tagName(node)),
    );
    row.append(open);
    attrs.hidden = false;
    for (const [name, value] of node.attrs) {
      const line = h("div", "dt-attr-line");
      line.append(attrSpan(name, value, ""));
      attrs.append(line);
    }
    const tail = h("div", "dt-tail");
    tail.append(document.createTextNode(isVoid(node) ? "/>" : ">"));
    if (DomModel.hasChildren(node) && !node.open)
      tail.append(h("span", "dt-dim", "…"), tagText(node, true));
    attrs.append(tail);
  }

  return {
    VOID_TAGS,
    shownKids,
    tagIsBroken,
    inlineText,
    tagText,
    drawLine,
    drawBroken,
  };
})();
