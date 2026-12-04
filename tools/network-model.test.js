// Run: node tools/network-model.test.js   (pure logic of ui/devtools/js/dt-network-model.js)
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ctx = { URL };
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(
    path.join(__dirname, "../ui/devtools/js/dt-network-model.js"),
    "utf8",
  ) + "\nthis.M = NetworkModel;",
  ctx,
);
const M = ctx.M;
let failed = 0;
const eq = (a, b, name) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    failed++;
    console.error("FAIL", name, JSON.stringify(a), "!==", JSON.stringify(b));
  }
};
const log = new M.RequestLog();
log.willBeSent({
  requestId: "1",
  timestamp: 10,
  type: "Document",
  request: {
    url: "http://localhost:5173/",
    method: "GET",
    headers: { Accept: "*/*", ":authority": "x", Cookie: "secret=1" },
  },
});
log.response({
  requestId: "1",
  type: "Document",
  response: {
    status: 200,
    statusText: "OK",
    mimeType: "text/html",
    headers: {},
    timing: {
      requestTime: 10.005,
      dnsStart: -1,
      dnsEnd: -1,
      connectStart: -1,
      connectEnd: -1,
      sslStart: -1,
      sslEnd: -1,
      sendStart: 1,
      sendEnd: 2,
      receiveHeadersEnd: 30,
    },
  },
});
log.finished({ requestId: "1", timestamp: 10.062, encodedDataLength: 4100 });
const e = log.items[0];
eq(
  [e.status, e.state, e.group, Math.round(M.duration(e))],
  [200, "done", "doc", 62],
  "basic lifecycle",
);
eq(M.tone(e), "ok", "tone ok");
eq(M.sizeText(e), "4.1 kB", "size");
eq(
  M.phases(e).map(([n]) => n),
  ["Queued", "Waiting", "Download"],
  "phases",
);
// redirect: the old request is finished with the redirect status, a new one starts under the same id
log.willBeSent({
  requestId: "2",
  timestamp: 11,
  type: "Fetch",
  request: { url: "http://x/a", method: "POST", headers: {}, postData: "a=1" },
});
log.willBeSent({
  requestId: "2",
  timestamp: 11.1,
  type: "Fetch",
  redirectResponse: { status: 302, statusText: "Found", headers: {} },
  request: { url: "http://x/b", method: "GET", headers: {} },
});
eq(log.items.length, 3, "redirect adds an entry");
eq(
  [log.items[1].status, log.items[1].redirected, M.tone(log.items[1])],
  [302, true, "warn"],
  "redirect shown as warn",
);
eq(log.byId.get("2").url, "http://x/b", "the id points at the latest hop");
log.failed({ requestId: "2", timestamp: 11.2, errorText: "net::ERR_FAILED" });
eq(
  [M.tone(log.items[2]), M.statusText(log.items[2]), M.sizeText(log.items[2])],
  ["bad", "failed", "—"],
  "failure",
);
eq(
  M.nameOf("http://localhost:5173/src/app.js?v=1"),
  { name: "app.js?v=1", host: "localhost:5173" },
  "name",
);
eq(
  M.matches(e, { group: "doc", text: "", errors: false }),
  true,
  "filter group",
);
eq(
  M.matches(e, { group: "xhr", text: "", errors: false }),
  false,
  "filter other group",
);
eq(
  M.matches(e, { group: "all", text: "5173", errors: false }),
  true,
  "filter text",
);
eq(
  M.matches(e, { group: "all", text: "", errors: true }),
  false,
  "errors only",
);
const post = log.items[1];
post.method = "POST";
post.postData = "it's";
post.requestHeaders = { "Content-Type": "text/plain", Cookie: "x" };
eq(
  M.toCurl(post),
  "curl 'http://x/a' \\\n  -X POST \\\n  -H 'Content-Type: text/plain' \\\n  --data-raw 'it'\\''s'",
  "curl quoting, no cookie",
);
eq(
  JSON.parse(
    M.toFetch(post)
      .replace(/^fetch\(.*?, /s, "")
      .replace(/\);$/, ""),
  ).body,
  "it's",
  "fetch body",
);
eq(
  M.query("http://x/?a=1&b=two"),
  [
    ["a", "1"],
    ["b", "two"],
  ],
  "query",
);
eq(M.prettyBody('{"a":1}', "application/json"), '{\n  "a": 1\n}', "json");
eq(
  M.why({
    initiator: {
      type: "script",
      stack: {
        callFrames: [
          {
            functionName: "submit",
            url: "http://x/app.js",
            lineNumber: 211,
            columnNumber: 18,
          },
        ],
      },
    },
  }),
  ["Started by a script: submit() ", "http://x/app.js", 212, 19],
  "initiator",
);
const b = M.bar(e, log.origin, 100);
eq(b.left, 0, "bar starts at the origin");
// the log is bounded
const big = new M.RequestLog();
for (let i = 0; i < M.MAX + 5; i++)
  big.willBeSent({
    requestId: "r" + i,
    timestamp: i,
    type: "Image",
    request: { url: "http://x/" + i },
  });
eq([big.items.length, big.takeRemoved().length], [M.MAX, 5], "bounded");
if (failed) process.exit(1);
console.log("network-model: all passed");
