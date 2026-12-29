// Run: node tools/pdf-fullscreen.test.js   (ui/pdf/js/app-bar.js: full screen, one page at a time)
// The viewer's scripts share one global scope; this test runs app-bar.js against small stand-ins for the
// page, the viewer state and the helpers it calls (core.js and viewer.js define the real ones).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "ui", "pdf", "js", "app-bar.js"),
  "utf8",
);

// Three pages of 768px at scale 1, with the 12px gaps and 16px padding the viewer uses.
const PAGE_H = 768;
const TOPS = [16, 796, 1576];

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

function viewer({
  zoomMode = "width",
  open = true,
  refuse = false,
  selecting = false,
} = {}) {
  const zooms = [];
  const toasts = [];
  const buttons = [];
  const listeners = {};
  let scrollClick = null;

  // The scroll box (#scroll): the page list scrolls inside it.
  const box = {
    scrollTop: 0,
    scrollHeight: 2400,
    clientHeight: 800,
    classList: new ClassList(),
    addEventListener(type, fn) {
      if (type === "click") scrollClick = fn;
    },
  };

  let fullscreenElement = null;
  const documentElement = {
    requestFullscreen() {
      if (refuse) return Promise.reject(new Error("refused"));
      fullscreenElement = documentElement;
      return Promise.resolve();
    },
  };
  const document = {
    documentElement,
    get fullscreenElement() {
      return fullscreenElement;
    },
    exitFullscreen() {
      fullscreenElement = null;
      return Promise.resolve();
    },
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
  };
  // The browser sends fullscreenchange once the window has changed; the test sends it by hand.
  const changed = () =>
    (listeners.fullscreenchange || []).forEach((fn) => fn());

  class Node {
    constructor() {
      this.attrs = {};
      this.children = [];
    }
    setAttribute(k, v) {
      this.attrs[k] = v;
    }
    replaceChildren(...c) {
      this.children = c;
    }
    append(...c) {
      this.children.push(...c);
    }
  }
  const V = {
    zoomMode,
    doc: open ? { n: 3 } : null,
    current: 1,
    scale: 1,
    tops: TOPS,
    pages: TOPS.map((_, k) => ({
      num: k + 1,
      el: { classList: new ClassList() },
    })),
    emit() {},
    on() {},
  };
  const sandbox = {
    document,
    V,
    console,
    Promise,
    ZOOM_STEPS: [1],
    Option: class Option {
      constructor(label, value) {
        this.label = label;
        this.value = value;
      }
    },
    el: () => new Node(),
    ic: (name) => ({ name }),
    iconBtn(icon, title, onClick) {
      const b = new Node();
      b.title = title;
      b.icon = icon;
      b.onClick = onClick;
      buttons.push(b);
      return b;
    },
    setZoom(mode) {
      zooms.push(mode);
      V.zoomMode = mode;
    },
    toast: (msg) => toasts.push(msg),
    zoomBy() {},
    goToPage() {},
    clamp: (v, lo, hi) => Math.min(hi, Math.max(lo, v)),
    natural: () => ({ w: 600, h: PAGE_H }),
    pageAt: (y) => {
      let i = 0;
      TOPS.forEach((t, k) => {
        if (t <= y) i = k;
      });
      return i;
    },
    scrollBox: () => box,
    $: (id) => (id === "scroll" ? box : null),
    window: { getSelection: () => ({ isCollapsed: !selecting }) },
    openFind() {},
    openMenu() {},
  };
  vm.runInNewContext(source, sandbox);

  // Builds the bar's middle part and returns its full screen button (the last one it makes).
  function button() {
    sandbox.viewerMid();
    return buttons.at(-1);
  }
  const label = (b) => b.attrs["aria-label"];
  const iconOf = (b) => b.children[0].name;
  // A click on the page list; `target` is the element clicked.
  const click = (target = { closest: () => null }) => scrollClick({ target });
  // The pages currently shown (the others are hidden by the stylesheet).
  const shown = () =>
    V.pages.filter((p) => p.el.classList.has("shown")).map((p) => p.num);
  // The browser scrolls the page list (find, a link): the viewer follows it.
  const scrollTo = (y) => {
    box.scrollTop = y;
    sandbox.presentFollow();
  };
  return {
    zooms,
    toasts,
    button,
    changed,
    click,
    scrollTo,
    shown,
    step: (dir) => sandbox.presentStep(dir),
    box,
    document,
    label,
    iconOf,
    V,
  };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

// Enters full screen through the button, as the user does.
async function presenting(options) {
  const p = viewer(options);
  p.button().onClick();
  await Promise.resolve();
  p.changed();
  return p;
}

test("the button enters full screen at fit page and leaves at the zoom the user had", async () => {
  const p = viewer({ zoomMode: "width" });
  const b = p.button();
  assert.strictEqual(p.label(b), "Full screen (F)");
  assert.strictEqual(p.iconOf(b), "fullscreen");

  b.onClick();
  await Promise.resolve();
  p.changed();
  assert.notStrictEqual(
    p.document.fullscreenElement,
    null,
    "the page is full screen",
  );
  assert.deepStrictEqual(p.zooms, ["page"]);
  assert.strictEqual(p.label(b), "Leave full screen (F)");
  assert.strictEqual(p.iconOf(b), "fullscreen-exit");

  b.onClick();
  await Promise.resolve();
  p.changed();
  assert.strictEqual(
    p.document.fullscreenElement,
    null,
    "the page left full screen",
  );
  assert.deepStrictEqual(p.zooms, ["page", "width"]);
  assert.strictEqual(p.label(b), "Full screen (F)");
  assert.strictEqual(p.iconOf(b), "fullscreen");
});

test("a percentage zoom comes back after full screen", async () => {
  const p = viewer({ zoomMode: 1.5 });
  const b = p.button();
  b.onClick();
  await Promise.resolve();
  p.changed();
  b.onClick();
  await Promise.resolve();
  p.changed();
  assert.deepStrictEqual(p.zooms, ["page", 1.5]);
});

test("full screen starts on the first page, and only that page is shown", async () => {
  const p = await presenting();
  assert.deepStrictEqual(p.shown(), [1]);
  assert.strictEqual(p.box.classList.has("presenting"), true);
});

test("the shown page is centred vertically on the background", async () => {
  const p = await presenting();
  // The page's middle sits at the middle of the 800px box: top 16 + 384 - 400 = 0.
  assert.strictEqual(p.box.scrollTop, 0);
  p.step(1);
  // Page 2 starts at 796: 796 + 384 - 400 = 780.
  assert.strictEqual(p.box.scrollTop, 780);
});

test("a click shows the next page only, and stops at the last one", async () => {
  const p = await presenting();
  p.click();
  assert.deepStrictEqual(p.shown(), [2]);
  p.click();
  assert.deepStrictEqual(p.shown(), [3]);
  p.click();
  assert.deepStrictEqual(p.shown(), [3]);
});

test("the arrow and page keys step one page at a time in both directions", async () => {
  const p = await presenting();
  p.step(1);
  assert.deepStrictEqual(p.shown(), [2]);
  p.step(-1);
  assert.deepStrictEqual(p.shown(), [1]);
  p.step(-1);
  assert.deepStrictEqual(p.shown(), [1]);
});

test("a scroll the viewer did not start (find, a link) shows the page it lands on", async () => {
  const p = await presenting();
  p.scrollTo(TOPS[2] + 100);
  assert.deepStrictEqual(p.shown(), [3]);
});

test("a click on a link, a form field or a text selection does not change the page", async () => {
  const p = await presenting();
  p.click({ closest: () => ({ tagName: "A" }) });
  assert.deepStrictEqual(p.shown(), [1]);
  const q = await presenting({ selecting: true });
  q.click();
  assert.deepStrictEqual(q.shown(), [1]);
});

test("outside full screen no page is hidden and a click or a step does nothing", async () => {
  const p = viewer();
  p.click();
  p.step(1);
  assert.deepStrictEqual(p.shown(), []);
  assert.strictEqual(p.box.classList.has("presenting"), false);
});

test("leaving full screen shows every page again", async () => {
  const p = await presenting();
  p.click();
  p.button().onClick();
  await Promise.resolve();
  p.changed();
  assert.deepStrictEqual(p.shown(), []);
  assert.strictEqual(p.box.classList.has("presenting"), false);
});

test("if the document closes while full screen, the zoom is not changed", async () => {
  const p = viewer({ zoomMode: "width" });
  const b = p.button();
  b.onClick();
  await Promise.resolve();
  p.V.doc = null;
  p.changed();
  p.document.exitFullscreen();
  p.changed();
  assert.deepStrictEqual(p.zooms, [], "no zoom is applied without a document");
});

test("a refused full screen request says so and leaves the page as it was", async () => {
  const p = viewer({ refuse: true });
  const b = p.button();
  b.onClick();
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(p.document.fullscreenElement, null);
  assert.deepStrictEqual(p.toasts, ["Full screen is not available here."]);
  assert.strictEqual(p.iconOf(b), "fullscreen");
});

(async () => {
  let failures = 0;
  for (const { name, fn } of cases) {
    try {
      await fn();
      console.log(`ok   ${name}`);
    } catch (error) {
      failures += 1;
      console.log(`FAIL ${name}\n     ${error.message}`);
    }
  }
  console.log(`\n${cases.length - failures} of ${cases.length} passed`);
  if (failures) process.exit(1);
})();
