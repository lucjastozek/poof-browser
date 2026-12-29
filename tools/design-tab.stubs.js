// Stubs for the Design tab smoke test: a DOM, the protocol and the devtools scripts loaded into a VM.
const fs = require("fs"),
  vm = require("vm");
const { coreHelpersSource } = require("./dt-core-helpers.js");
class El {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.cls = new Set();
    this.attrs = {};
    this.listeners = {};
    this._text = "";
    this.hidden = false;
    this.style = {
      setProperty(k, v) {
        this[k] = v;
      },
    };
    this.dataset = {};
    this.parentElement = null;
  }
  get classList() {
    const s = this.cls;
    return {
      add: (...c) => c.forEach((x) => s.add(x)),
      remove: (c) => s.delete(c),
      toggle: (c, on) =>
        on === undefined
          ? s.has(c)
            ? s.delete(c)
            : s.add(c)
          : on
            ? s.add(c)
            : s.delete(c),
      contains: (c) => s.has(c),
    };
  }
  set className(v) {
    this.cls = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this.cls].join(" ");
  }
  append(...n) {
    n.forEach((x) => {
      const add = x && x.children && x.tag === "#frag" ? [...x.children] : [x];
      add.forEach((child) => {
        if (!child || !child.tag) {
          this.children.push(child);
          return;
        }
        if (child.parentElement) child.remove();
        child.parentElement = this;
        this.children.push(child);
      });
    });
  }
  appendChild(n) {
    this.append(n);
    return n;
  }
  prepend(n) {
    this.children.unshift(n);
  }
  remove() {
    if (this.parentElement)
      this.parentElement.children = this.parentElement.children.filter(
        (child) => child !== this,
      );
    this.parentElement = null;
  }
  get isConnected() {
    let at = this;
    while (at) {
      if (at === document.body) return true;
      at = at.parentElement;
    }
    return false;
  }
  get firstChild() {
    return this.children[0];
  }
  set textContent(v) {
    this.children = [];
    this._text = v;
  }
  get textContent() {
    return (
      this._text +
      this.children.map((c) => c.textContent || c.data || "").join("")
    );
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
  }
  getAttribute(k) {
    return this.attrs[k] || null;
  }
  addEventListener(t, f) {
    (this.listeners[t] = this.listeners[t] || []).push(f);
  }
  removeEventListener() {}
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
  querySelectorAll(selector) {
    const matches = (el, query) => {
      if (query[0] === ".") return el.cls.has(query.slice(1));
      if (query === "button") return el.tag === "button";
      if (query === "button:not(:disabled)")
        return el.tag === "button" && !el.disabled;
      if (query === "input:not(:disabled)")
        return el.tag === "input" && !el.disabled;
      if (query === "[href]") return el.attrs.href !== undefined;
      if (query === '[tabindex]:not([tabindex="-1"])')
        return el.attrs.tabindex !== undefined;
      if (query === "[aria-label]") return el.attrs["aria-label"] !== undefined;
      return false;
    };
    const found = [];
    const visit = (el) =>
      (el.children || []).forEach((child) => {
        if (!child || !child.tag) return;
        if (selector.split(",").some((query) => matches(child, query.trim())))
          found.push(child);
        visit(child);
      });
    visit(this);
    return found;
  }
  focus() {
    document.activeElement = this;
  }
  blur() {
    if (document.activeElement === this) document.activeElement = null;
  }
  select() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  contains(target) {
    if (this === target) return true;
    return this.children.some(
      (child) => child && child.contains && child.contains(target),
    );
  }
  replaceChildren(...n) {
    this.children.forEach((child) => {
      if (child && child.parentElement === this) child.parentElement = null;
    });
    this.children = [];
    this._text = "";
    this.append(...n);
  }
  get scrollTop() {
    return this._st || 0;
  }
  set scrollTop(v) {
    this._st = v;
  }
}
const document = {
  listeners: {},
  addEventListener(type, handler) {
    (this.listeners[type] = this.listeners[type] || []).push(handler);
  },
  activeElement: null,
  createElement: (t) => new El(t),
  createTextNode: (d) => ({ data: d }),
  createDocumentFragment: () => {
    const e = new El("#frag");
    return e;
  },
  body: new El("body"),
  documentElement: new El("html"),
};
const pageColorVariables = [
  { name: "--brand-primary", color: "rgb(214, 73, 51)" },
  { name: "--brand-primary-alias", color: "#d64933" },
  { name: "--brand-secondary", color: "rgb(35, 181, 211)" },
];
const calls = [];
const stubState = { failNextStyleWrite: false };
const cdp = {
  handlers: {},
  on(n, f) {
    this.handlers[n] = f;
  },
  send: async (m, p) => {
    calls.push([m, p]);
    if (stubState.failNextStyleWrite && m === "DOM.setAttributeValue") {
      stubState.failNextStyleWrite = false;
      throw new Error("mock write failure");
    }
    if (m === "CSS.getComputedStyleForNode")
      return {
        computedStyle: [
          ["display", "inline-flex"],
          ["flex-direction", "row"],
          ["padding-top", "12px"],
          ["padding-right", "24px"],
          ["padding-bottom", "12px"],
          ["padding-left", "24px"],
          ["border-top-left-radius", "8px"],
          ["opacity", "1"],
          ["background-color", "rgb(59, 76, 202)"],
          ["color", "rgb(255, 255, 255)"],
          ["font-size", "14px"],
          ["font-weight", "600"],
          ["column-gap", "8px"],
          ["row-gap", "8px"],
          ["justify-content", "center"],
          ["align-items", "center"],
          ["width", "148px"],
          ["height", "40px"],
        ].map(([name, value]) => ({ name, value })),
      };
    if (m === "CSS.getMatchedStylesForNode")
      return {
        matchedCSSRules: [
          {
            rule: {
              origin: "regular",
              selectorList: { text: ".btn.primary" },
              style: {
                styleSheetId: "s1",
                range: { startLine: 40 },
                cssProperties: [
                  { name: "padding", value: "12px 24px" },
                  { name: "background", value: "#3b4cca" },
                ],
              },
            },
          },
        ],
      };
    if (m === "Runtime.evaluate") {
      if (p.expression === "location.origin")
        return { result: { value: "http://localhost:5173" } };
      if (p.expression.includes("styles.item(i)"))
        return { result: { value: pageColorVariables } };
      if (p.expression.includes(".info()"))
        return {
          result: {
            value: {
              name: "button.btn.primary",
              w: 148,
              h: 40,
              font: "Arial 600 14px/normal",
              color: "rgb(255, 255, 255)",
              bg: "rgb(59, 76, 202)",
              up: 0,
            },
          },
        };
      return { result: { value: 1 } };
    }
    return {};
  },
};
const posted = [];
const ctx = {
  document,
  cdp,
  console,
  CSS: { supports: () => true },
  setTimeout,
  clearTimeout,
  getComputedStyle: (e) => ({ color: e.style.color || "rgb(0, 0, 0)" }),
  h: (tag, cls, text) => {
    const e = new El(tag);
    if (cls) e.className = cls;
    if (text != null) e._text = String(text);
    return e;
  },
  iconButton: (name, label, onClick) => {
    const e = new El("button");
    e.className = "dt-icon-btn";
    e.title = label;
    e.setAttribute("aria-label", label);
    e.addEventListener("click", onClick);
    return e;
  },
  icon: () => new El("svg"),
  post: (m) => posted.push(m),
  copyText: () => {},
  errorText: String,
  Elements: { clearHighlight() {}, HIGHLIGHT: {}, reveal() {} },
  StyleRules: {
    sheetUrl: () => "http://localhost:5173/src/app.css?t=1",
    sheetUrls: () => ["http://localhost:5173/src/app.css"],
    sheetSources: () => ["webpack://x/./src/app.css"],
  },
};
vm.createContext(ctx);
const files = [
  "dt-design-model",
  "dt-lens",
  "dt-design-tip",
  "dt-elements-tools",
  "dt-design-rows",
  "dt-design-layout",
  "dt-design-color",
  "dt-design-page-colors",
  "dt-design-writer",
  "dt-design-code",
  "dt-design-head",
  "dt-design-foot",
  "dt-design",
  "dt-design-review",
].map((f) => fs.readFileSync("ui/devtools/js/" + f + ".js", "utf8"));
vm.runInContext(
  coreHelpersSource() +
    "\n;\n" +
    files.join("\n;\n") +
    "\n;this.Design=Design;this.DesignReview=DesignReview;this.Lens=Lens;this.DesignModel=DesignModel;",
  ctx,
);

module.exports = { El, document, calls, cdp, posted, ctx, stubState };
