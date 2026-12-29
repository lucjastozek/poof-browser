// Run: node tools/pdf-layout.test.js
// Loads the real ui/pdf/js/viewer.js and ui/pdf/js/app-bar.js into one scope, with stand-ins for the browser
// pieces they use: a scroll box that clamps scrollTop like a browser does, and the page list's height.
// It checks the full screen layout: each page, the first and the last included, sits in the middle of the view.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const read = (f) =>
  fs.readFileSync(path.join(__dirname, "..", "ui", "pdf", "js", f), "utf8");
const BOX_H = 800;
const BOX_W = 1000;

class ClassList {
  constructor() {
    this.set = new Set();
  }
  add(c) {
    this.set.add(c);
  }
  remove(c) {
    this.set.delete(c);
  }
  has(c) {
    return this.set.has(c);
  }
  toggle(c, on) {
    if (on) this.set.add(c);
    else this.set.delete(c);
  }
}

// Slides are wide: at fit page they are limited by the width and leave room above and below, which is where the
// first and last pages used to sit off-centre.
function viewer({ pageCount = 3, pageW = 1280, pageH = 720 } = {}) {
  const pagesEl = { style: {}, children: [] };
  const box = {
    clientHeight: BOX_H,
    clientWidth: BOX_W,
    classList: new ClassList(),
    _top: 0,
    get scrollHeight() {
      return parseFloat(pagesEl.style.height) || 0;
    },
    get scrollTop() {
      return this._top;
    },
    // Like a browser: a scroll position is kept within the scrollable range.
    set scrollTop(y) {
      this._top = Math.min(
        Math.max(0, y),
        Math.max(0, this.scrollHeight - this.clientHeight),
      );
    },
    addEventListener() {},
  };
  let fullscreenElement = null;
  const listeners = {};
  const document = {
    documentElement: {},
    get fullscreenElement() {
      return fullscreenElement;
    },
    getElementById: (id) =>
      id === "scroll" ? box : id === "pages" ? pagesEl : null,
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    createElement: () => ({
      style: {},
      classList: new ClassList(),
      dataset: {},
      addEventListener() {},
    }),
  };
  const observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const sandbox = {
    document,
    $: (id) => document.getElementById(id),
    IntersectionObserver: observer,
    ResizeObserver: observer,
    pdfjsLib: { GlobalWorkerOptions: {} },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    setTimeout: () => 0,
    clearTimeout() {},
    console,
    Promise,
    toast() {},
    clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)), // from core.js
    Option: class {},
    el: () => ({
      style: {},
      classList: new ClassList(),
      append() {},
      setAttribute() {},
      addEventListener() {},
    }),
    ic: () => ({}),
    iconBtn: () => ({
      setAttribute() {},
      replaceChildren() {},
      addEventListener() {},
    }),
    window: {
      addEventListener() {},
      getSelection: () => ({ isCollapsed: true }),
    },
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(read("viewer.js") + "\n" + read("app-bar.js"), context);

  // The document: pages of the given size, as the viewer has them once their sizes are known.
  // (V is a top-level const, so it is read from the context rather than from the sandbox object.)
  const V = vm.runInContext("V", context);
  V.doc = { n: pageCount };
  V.pages = Array.from({ length: pageCount }, (_, k) => ({
    num: k + 1,
    el: {
      style: { setProperty() {} },
      classList: new ClassList(),
      dataset: {},
      __page: null,
    },
    w: pageW,
    h: pageH,
    rendered: false,
    want: false,
    busy: false,
  }));
  V.pages.forEach((p) => (p.el.__page = p));
  V.zoomMode = "width";
  V.current = 1;

  const fire = (type) => (listeners[type] || []).forEach((fn) => fn());
  return {
    V,
    box,
    pagesEl,
    sandbox,
    // Enters or leaves full screen the way the browser does: the state changes, then the window resizes.
    setFullscreen(on) {
      fullscreenElement = on ? document.documentElement : null;
      fire("fullscreenchange");
      // The window resize reaches the viewer as a size change of the scroll box.
      sandbox.relayout(true);
    },
    shown: () =>
      V.pages.filter((p) => p.el.classList.has("shown")).map((p) => p.num),
    // Where the shown page's middle is, measured from the top of the visible area.
    middleOnScreen(n) {
      const i = n - 1;
      const mid = V.tops[i] + (V.pages[i].h * V.scale) / 2;
      return mid - box.scrollTop;
    },
  };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

test("in full screen the first page is centred in the view", () => {
  const p = viewer();
  p.setFullscreen(true);
  assert.deepStrictEqual(p.shown(), [1]);
  assert.strictEqual(Math.round(p.middleOnScreen(1)), BOX_H / 2);
});

test("in full screen the last page is centred in the view", () => {
  const p = viewer();
  p.setFullscreen(true);
  p.sandbox.presentStep(1);
  p.sandbox.presentStep(1);
  assert.deepStrictEqual(p.shown(), [3]);
  assert.strictEqual(Math.round(p.middleOnScreen(3)), BOX_H / 2);
});

test("every page is centred in full screen, and nothing else is shown", () => {
  const p = viewer();
  p.setFullscreen(true);
  for (const n of [1, 2, 3]) {
    p.sandbox.showPresentPage(n);
    assert.deepStrictEqual(p.shown(), [n]);
    assert.strictEqual(Math.round(p.middleOnScreen(n)), BOX_H / 2, `page ${n}`);
  }
});

test("a page taller than the view is still centred on its middle", () => {
  const p = viewer({ pageH: 2000 });
  p.setFullscreen(true);
  p.sandbox.showPresentPage(2);
  assert.strictEqual(Math.round(p.middleOnScreen(2)), BOX_H / 2);
});

test("leaving full screen returns the pages to their normal place", () => {
  const p = viewer();
  p.setFullscreen(true);
  p.setFullscreen(false);
  assert.strictEqual(
    p.V.tops[0],
    16,
    "the first page starts at the normal padding",
  );
  assert.deepStrictEqual(p.shown(), []);
});

(() => {
  let failures = 0;
  for (const { name, fn } of cases) {
    try {
      fn();
      console.log(`ok   ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FAIL ${name}\n     ${error.message}`);
    }
  }
  console.log(`\n${cases.length - failures} of ${cases.length} passed`);
  if (failures) process.exit(1);
})();
