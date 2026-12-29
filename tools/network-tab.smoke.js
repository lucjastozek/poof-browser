// Smoke test of the Network tab with a stub DOM and stub protocol (no browser needed).
// Run from the repository root: node tools/network-tab.smoke.js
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
    this.style = { setProperty() {} };
    this.dataset = {};
  }
  get classList() {
    const s = this.cls;
    return {
      add: (...c) => c.forEach((x) => s.add(x)),
      remove: (c) => s.delete(c),
      toggle: (c, on) => (on ? s.add(c) : s.delete(c)),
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
    n.forEach((x) => this.children.push(x));
  }
  remove() {
    this.removed = true;
  }
  get firstChild() {
    return this.children[0];
  }
  get lastChild() {
    return this.children[this.children.length - 1];
  }
  get nextElementSibling() {
    return null;
  }
  get previousElementSibling() {
    return null;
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
    return this.attrs[k];
  }
  addEventListener(t, f) {
    (this.listeners[t] = this.listeners[t] || []).push(f);
  }
  removeEventListener() {}
  querySelector() {
    return null;
  }
  replaceChildren(...n) {
    this.children = [];
    this._text = "";
    this.append(...n);
  }
  focus() {}
}
const document = {
  addEventListener() {},
  createElement: (t) => new El(t),
  createTextNode: (d) => ({ data: d }),
  body: new El("body"),
};
const calls = [];
const handlers = {};
const cdp = {
  on(n, f) {
    handlers[n] = f;
  },
  send: async (m, p) => {
    calls.push([m, p]);
    if (m === "Network.getResponseBody")
      return { body: '{"error":"email required"}', base64Encoded: false };
    return {};
  },
};
const ctx = {
  document,
  cdp,
  console,
  setTimeout,
  clearTimeout,
  URL,
  JSON,
  h: (tag, cls, text) => {
    const e = new El(tag);
    if (cls) e.className = cls;
    if (text != null) e._text = String(text);
    return e;
  },
  icon: () => new El("svg"),
  iconButton: (n, l, f) => {
    const b = new El("button");
    b.className = "dt-icon-btn";
    if (f) b.addEventListener("click", f);
    return b;
  },
  perFrame: (fn) => () => setTimeout(fn, 0),
  copyText: (t) => {
    ctx.copied = t;
  },
  errorText: String,
  DT: { openSource() {} },
};
vm.createContext(ctx);
const files = [
  "dt-design-model",
  "dt-design-tip",
  "dt-design-rows",
  "dt-network-model",
  "dt-network-sheet",
  "dt-network",
].map((f) => fs.readFileSync("ui/devtools/js/" + f + ".js", "utf8"));
vm.runInContext(
  coreHelpersSource() +
    "\n;\n" +
    files.join("\n;\n") +
    "\n;this.Network=Network;",
  ctx,
);
const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const find = (e, pred, out = []) => {
  if (pred(e)) out.push(e);
  for (const c of e.children || []) find(c, pred, out);
  return out;
};
(async () => {
  const pane = new El("section");
  ctx.Network.build(pane);
  ctx.Network.setVisible(true);
  const enable = calls.find((c) => c[0] === "Network.enable");
  if (!enable || !enable[1].maxTotalBufferSize) {
    console.error("enable should bound the buffers");
    process.exit(1);
  }
  handlers["Network.requestWillBeSent"]({
    requestId: "1",
    timestamp: 5,
    type: "Fetch",
    request: {
      url: "http://localhost:5173/api/signup",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      postData: '{"a":1}',
    },
    initiator: {
      type: "script",
      stack: {
        callFrames: [
          {
            functionName: "submit",
            url: "http://localhost:5173/app.js",
            lineNumber: 211,
            columnNumber: 18,
          },
        ],
      },
    },
  });
  handlers["Network.responseReceived"]({
    requestId: "1",
    type: "Fetch",
    response: {
      status: 500,
      statusText: "Error",
      mimeType: "application/json",
      headers: {},
      timing: {
        requestTime: 5.001,
        sendEnd: 1,
        receiveHeadersEnd: 280,
        dnsStart: -1,
        dnsEnd: -1,
        connectStart: -1,
        connectEnd: -1,
        sslStart: -1,
        sslEnd: -1,
      },
    },
  });
  handlers["Network.loadingFinished"]({
    requestId: "1",
    timestamp: 5.31,
    encodedDataLength: 300,
  });
  await wait();
  const rows = find(
    pane,
    (e) => e.cls && e.cls.has("dt-n-row") && !e.cls.has("dt-n-headrow"),
  );
  if (rows.length !== 1) {
    console.error("expected one row, got", rows.length);
    process.exit(1);
  }
  const text = rows[0].textContent;
  for (const want of ["signup", "500", "Fetch", "300 B"])
    if (!text.includes(want)) {
      console.error("row misses", want, "in", text);
      process.exit(1);
    }
  if (!pane.textContent.includes("1 request")) {
    console.error("summary missing");
    process.exit(1);
  }
  rows[0].listeners.click[0]();
  await wait();
  const sheet = find(pane, (e) => e.cls && e.cls.has("dt-n-sheet"))[0];
  if (!sheet) {
    console.error("sheet did not open");
    process.exit(1);
  }
  for (const want of [
    "POST",
    "Started by a script: submit()",
    "Send again",
    "Copy as cURL",
    "Request headers",
  ])
    if (!sheet.textContent.includes(want)) {
      console.error("sheet misses", want);
      process.exit(1);
    }
  // Response tab fetches the body
  const tabs = find(sheet, (e) => e.cls && e.cls.has("dt-d-seg-btn"));
  tabs.find((b) => b.textContent === "Response").listeners.click[0]();
  await wait(30);
  if (
    !calls.some(
      (c) => c[0] === "Network.getResponseBody" && c[1].requestId === "1",
    )
  ) {
    console.error("body not requested");
    process.exit(1);
  }
  if (
    !find(
      pane,
      (e) => e.cls && e.cls.has("dt-n-sheet"),
    )[0].textContent.includes("email required")
  ) {
    console.error("body not shown");
    process.exit(1);
  }
  // a POST asks before sending again
  const send =
    find(
      sheet,
      (e) => e.tag === "button" && e.textContent === "Send again",
    )[0] ||
    find(pane, (e) => e.tag === "button" && e.textContent === "Send again")[0];
  send.listeners.click[0]();
  await wait();
  if (
    calls.some(
      (c) => c[0] === "Runtime.evaluate" && /fetch\(/.test(c[1].expression),
    )
  ) {
    console.error("POST was resent without asking");
    process.exit(1);
  }
  // a new page clears the list
  handlers["Runtime.executionContextsCleared"]();
  await wait();
  if (
    find(
      pane,
      (e) =>
        e.cls &&
        e.cls.has("dt-n-row") &&
        !e.cls.has("dt-n-headrow") &&
        !e.removed,
    ).length !== 0
  ) {
    console.error("list not cleared");
    process.exit(1);
  }
  ctx.Network.setVisible(false);
  if (!calls.some((c) => c[0] === "Network.disable")) {
    console.error("domain not switched off");
    process.exit(1);
  }
  console.log("network smoke test passed");
  process.exit(0);
})().catch((e) => {
  console.error("SMOKE FAIL", e);
  process.exit(1);
});
