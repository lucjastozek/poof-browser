/* DevTools panel: the Design tab's model: the changes made to one element, and pure helpers (style
   text, colours, contrast, plain names). Nothing is drawn or sent here, so tools/design-model.test.js
   can load it alone. */
"use strict";

const DesignModel = (() => {
  const px = (value) => {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  };
  const round = (n) => Math.round(n * 100) / 100;
  const toPx = (n) => round(n) + "px";

  /** Four sides in the shortest CSS form. */
  function shorthand4(top, right, bottom, left) {
    const [t, r, b, l] = [top, right, bottom, left].map(toPx);
    if (t === r && r === b && b === l) return t;
    if (t === b && r === l) return t + " " + r;
    if (r === l) return t + " " + r + " " + b;
    return t + " " + r + " " + b + " " + l;
  }

  /** A style attribute as [name, value] pairs; a `;` inside quotes or brackets does not split. */
  function parseDecls(text) {
    const source = String(text || "");
    const out = [];
    let depth = 0;
    let quote = "";
    let start = 0;
    const push = (end) => {
      const part = source.slice(start, end);
      const at = part.indexOf(":");
      if (at > 0)
        out.push([
          part.slice(0, at).trim().toLowerCase(),
          part.slice(at + 1).trim(),
        ]);
    };
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === quote && source[i - 1] !== "\\") quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === "(") depth += 1;
      else if (c === ")") depth = Math.max(0, depth - 1);
      else if (c === ";" && depth === 0) {
        push(i);
        start = i + 1;
      }
    }
    push(source.length);
    return out;
  }

  const joinDecls = (pairs) =>
    pairs.map(([name, value]) => name + ": " + value + ";").join(" ");

  /** A style attribute with `props` (name, value pairs) set; an empty value removes a property. */
  function mergeInline(text, props) {
    const pairs = parseDecls(text);
    for (const [name, value] of props) {
      const at = pairs.findIndex((pair) => pair[0] === name);
      if (value === "") {
        if (at >= 0) pairs.splice(at, 1);
      } else if (at >= 0) pairs[at][1] = value;
      else pairs.push([name, value]);
    }
    return joinDecls(pairs);
  }

  /** [r, g, b, a] of an `rgb()`, `rgba()` or `#hex` colour; null for anything else. */
  function parseColor(text) {
    const value = String(text || "").trim();
    const fn =
      /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(
        value,
      );
    if (fn) {
      const raw = fn[4];
      const alpha =
        raw === undefined
          ? 1
          : raw.endsWith("%")
            ? parseFloat(raw) / 100
            : parseFloat(raw);
      return [Number(fn[1]), Number(fn[2]), Number(fn[3]), alpha];
    }
    const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
    if (!hex) return null;
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4)
      digits = [...digits].map((d) => d + d).join("");
    if (digits.length !== 6 && digits.length !== 8) return null;
    const byte = (i) => parseInt(digits.slice(i, i + 2), 16);
    return [byte(0), byte(2), byte(4), digits.length === 8 ? byte(6) / 255 : 1];
  }

  const toHex = ([r, g, b]) =>
    "#" +
    [r, g, b]
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");

  /** RGB to HSV (hue in degrees, saturation and value from 0 to 1). */
  function rgb2hsv([r, g, b]) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let hue = 0;
    if (delta) {
      hue =
        max === r
          ? ((g - b) / delta) % 6
          : max === g
            ? (b - r) / delta + 2
            : (r - g) / delta + 4;
      hue = (hue * 60 + 360) % 360;
    }
    return [hue, max ? delta / max : 0, max];
  }

  function hsv2rgb(hue, saturation, value) {
    const channel = (n) => {
      const k = (n + hue / 60) % 6;
      return (
        (value - value * saturation * Math.max(0, Math.min(k, 4 - k, 1))) * 255
      );
    };
    return [channel(5), channel(3), channel(1)];
  }

  function luminance([r, g, b]) {
    const lin = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  /** WCAG contrast ratio of two colours, to one decimal (alpha ignored). */
  function contrast(foreground, background) {
    const a = luminance(foreground);
    const b = luminance(background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    return Math.round(ratio * 10) / 10;
  }

  /** The WCAG level a contrast ratio reaches for normal text. */
  const grade = (ratio) =>
    ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA large" : "Low";

  /** Plain names of the properties, for the review summary. */
  const LABELS = {
    display: "Layout",
    "flex-direction": "Direction",
    gap: "Gap",
    padding: "Padding",
    width: "Width",
    height: "Height",
    "border-radius": "Corner radius",
    opacity: "Opacity",
    "background-color": "Fill",
    color: "Text color",
    "font-size": "Text size",
    "font-weight": "Text weight",
    "justify-content": "Align",
    "align-items": "Align",
  };
  const label = (prop) => LABELS[prop] || prop;

  /** A CSS rule: `selector { name: value; ... }` from [name, value] pairs. */
  const cssBlock = (selector, pairs) =>
    selector +
    " {\n" +
    pairs.map(([name, value]) => "  " + name + ": " + value + ";").join("\n") +
    "\n}";

  /** What a control does, for its tooltip: [title, text]. */
  const HELP = {
    display: [
      "Layout",
      "Row and Column line the items up. Block stacks them like paragraphs.",
    ],
    gap: ["Gap", "The space between the items inside a box."],
    "justify-content": ["Align", "Where the items sit inside the box."],
    padding: [
      "Padding",
      "The space between a box's edge and what's inside it.",
    ],
    width: [
      "Hug, Fill or Fixed",
      "Hug fits the content, Fill stretches to the parent, Fixed is a set size.",
    ],
    height: [
      "Hug, Fill or Fixed",
      "Hug fits the content, Fill stretches to the parent, Fixed is a set size.",
    ],
    "border-radius": [
      "Corner radius",
      "How round the corners are. 0 is sharp.",
    ],
    opacity: ["Opacity", "How see-through the element is. 100 is solid."],
    "background-color": ["Fill", "The colour behind the content of a box."],
    "font-size": ["Text size", "How tall the letters are, in pixels."],
    "font-weight": [
      "Text weight",
      "How thick the strokes are. Regular is 400, Bold is 700.",
    ],
    color: ["Text color", "The colour of the letters."],
    pick: [
      "Pick an element",
      "Click to pick an element on the page. Or hold Alt to aim, scroll to a parent, Shift+scroll to a sibling, and Alt+click to pin it.",
    ],
    state: [
      "State",
      "See the element as it looks when hovered, pressed or focused.",
    ],
    view: [
      "Design or Code",
      "Design edits with controls. Code shows the CSS your changes make.",
    ],
    scope: [
      "Apply to",
      "Choose whether saving these changes should affect every element matched by the rule or keep them only for this element.",
    ],
    compare: [
      "Hold to compare",
      "Press and hold to see the page without your changes.",
    ],
    reset: ["Reset", "Puts the element back as it was before your changes."],
    implement: [
      "Implement in code",
      "Writes your changes into your project's files. You review the exact change first.",
    ],
    boost: [
      "Keep as Boost",
      "Saves your changes as a poof Boost for this site without editing project files.",
    ],
  };

  /** The changes made to one element: property -> { before, after }, and the style text. */
  class ChangeSet {
    constructor(originalInline) {
      this.original = originalInline || "";
      this.inline = this.original;
      this.items = new Map();
    }
    /** Records a change; setting a property back to its first value drops it. */
    set(prop, before, after) {
      const item = this.items.get(prop);
      if (!item) {
        if (before !== after) this.items.set(prop, { before, after });
      } else if (item.before === after) this.items.delete(prop);
      else item.after = after;
    }
    has(prop) {
      return this.items.has(prop);
    }
    get size() {
      return this.items.size;
    }
    /** The style text after `props` are applied (remembered as the current one). */
    write(props) {
      this.inline = mergeInline(this.inline, props);
      return this.inline;
    }
    /** The style text with no changes. */
    withoutChanges() {
      return this.original;
    }
    /** The style text with all changes. */
    withChanges() {
      return this.inline;
    }
    reset() {
      this.items.clear();
      this.inline = this.original;
      return this.original;
    }
    /** The changes as a CSS block for `selector`. */
    asCss(selector) {
      return cssBlock(
        selector,
        [...this.items].map(([name, v]) => [name, v.after]),
      );
    }
  }

  return {
    px,
    toPx,
    shorthand4,
    parseDecls,
    mergeInline,
    parseColor,
    toHex,
    rgb2hsv,
    hsv2rgb,
    contrast,
    grade,
    label,
    cssBlock,
    HELP,
    ChangeSet,
  };
})();
