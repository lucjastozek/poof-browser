// Run: node tools/pip-track.test.js   (src/pip/track.js: which videos count as the user's)
// The browser fills in __SEEDED__ (src/pip/mod.rs); this test does the same and runs the script against a small
// stand-in for the page: its events, a video element and the clock.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "src", "pip", "track.js"),
  "utf8",
);

// `session` is the tab's state across reloads: its session storage and the wall clock. Each call to page() is a
// new document; pass the same session to simulate a reload.
function page({ seeded, session = { storage: {}, wall: 0 } }) {
  let clock = 1000;
  const posts = [];
  class HTMLVideoElement {}
  const documentListeners = {};
  const windowListeners = {};
  const document = {
    body: {},
    addEventListener(type, fn) {
      (documentListeners[type] ||= []).push(fn);
    },
  };
  const window = {
    __poofPost: (text) => posts.push(JSON.parse(text)),
    addEventListener(type, fn) {
      (windowListeners[type] ||= []).push(fn);
    },
  };
  const sessionStorage = {
    getItem: (k) => (k in session.storage ? session.storage[k] : null),
    setItem: (k, v) => {
      session.storage[k] = String(v);
    },
    removeItem: (k) => {
      delete session.storage[k];
    },
  };
  const sandbox = {
    window,
    document,
    HTMLVideoElement,
    Element: { prototype: { attachShadow() {} } },
    navigator: { userActivation: { isActive: false } },
    performance: { now: () => clock },
    Date: { now: () => session.wall },
    sessionStorage,
    console,
  };
  vm.runInNewContext(source.replace("__SEEDED__", String(seeded)), sandbox);

  // Dispatches an event to the page's listeners. `trusted` marks a user's press.
  function fire(type, target, { trusted = false } = {}) {
    const event = { type, target, isTrusted: trusted };
    for (const fn of [
      ...(windowListeners[type] || []),
      ...(documentListeners[type] || []),
    ])
      fn(event);
  }
  function video({ duration = 600, muted = false, volume = 1 } = {}) {
    const v = Object.create(HTMLVideoElement.prototype);
    Object.assign(v, {
      paused: false,
      ended: false,
      muted,
      volume,
      duration,
      isConnected: true,
      srcObject: null,
    });
    return v;
  }
  return { posts, fire, video, uv: () => window.__poofUV };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

test("a video that starts without a press is not the user's, unless the tab was seeded", () => {
  const p = page({ seeded: false });
  const v = p.video();
  p.fire("playing", v);
  assert.strictEqual(p.uv().has(v), false);
  assert.deepStrictEqual(p.posts, []);
});

test("a seeded tab's content video that starts without a press counts as the user's", () => {
  const p = page({ seeded: true });
  const v = p.video({ duration: 2400 });
  p.fire("playing", v);
  assert.strictEqual(p.uv().has(v), true);
  assert.deepStrictEqual(p.posts, [{ t: "vid" }]);
});

test("a seeded tab still ignores previews and muted autoplay", () => {
  const p = page({ seeded: true });
  const preview = p.video({ duration: 30 });
  p.fire("playing", preview);
  const muted = p.video({ duration: 2400, muted: true });
  p.fire("playing", muted);
  assert.strictEqual(p.uv().has(preview), false, "a short clip is a preview");
  assert.strictEqual(
    p.uv().has(muted),
    false,
    "muted autoplay is not listened to",
  );
  assert.deepStrictEqual(p.posts, []);
});

test("a video the user starts with a press counts, seeded or not", () => {
  for (const seeded of [false, true]) {
    const p = page({ seeded });
    const v = p.video({ duration: 2400 });
    p.fire("pointerdown", null, { trusted: true });
    p.fire("play", v);
    p.fire("playing", v);
    assert.strictEqual(p.uv().has(v), true, `seeded=${seeded}`);
    assert.deepStrictEqual(p.posts, [{ t: "vid" }], `seeded=${seeded}`);
  }
});

test("a script press (not from the user) does not count as a press", () => {
  const p = page({ seeded: false });
  const v = p.video({ duration: 2400 });
  p.fire("pointerdown", null, { trusted: false });
  p.fire("play", v);
  assert.strictEqual(p.uv().has(v), false);
});

// Reloads: the first page starts a video with a press, and the reloaded page gets it started again without one.
function reloadWhile({ paused, waitMs }) {
  const session = { storage: {}, wall: 1700000000000 };
  const before = page({ seeded: false, session });
  const v = before.video({ duration: 2400 });
  before.fire("pointerdown", null, { trusted: true });
  before.fire("playing", v);
  if (paused) {
    v.paused = true;
    before.fire("pause", v);
  }
  before.fire("pagehide", null);
  session.wall += waitMs;
  const after = page({ seeded: false, session });
  const again = after.video({ duration: 2400 });
  after.fire("playing", again);
  return after.uv().has(again);
}

test("a video playing when the page reloads counts when the reloaded page starts it again", () => {
  assert.strictEqual(reloadWhile({ paused: false, waitMs: 2000 }), true);
});

test("a reload carries the video over for three minutes only", () => {
  assert.strictEqual(reloadWhile({ paused: false, waitMs: 200000 }), false);
});

test("a video paused before the reload does not carry over", () => {
  assert.strictEqual(reloadWhile({ paused: true, waitMs: 2000 }), false);
});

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
