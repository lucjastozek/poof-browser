/* DevTools panel: the Network tab's model: the list of requests (bounded), how they are told
   apart and timed, and the small pure helpers around them (sizes, filters, copy as cURL/fetch).
   No protocol calls and nothing drawn here, so it can be tested on its own
   (tools/network-model.test.js). */
"use strict";

const NetworkModel = (() => {
  const MAX = 1000;
  const TYPES = [
    ["all", "All"],
    ["xhr", "Fetch/XHR"],
    ["js", "JS"],
    ["css", "CSS"],
    ["img", "Img"],
    ["font", "Font"],
    ["doc", "Doc"],
    ["other", "Other"],
  ];
  const GROUPS = {
    XHR: "xhr",
    Fetch: "xhr",
    Script: "js",
    Stylesheet: "css",
    Image: "img",
    Font: "font",
    Document: "doc",
  };
  const groupOf = (type) => GROUPS[type] || "other";

  /** One request as the tab shows it. Times are milliseconds on the browser's own clock. */
  function entry(uid, p) {
    const request = p.request || {};
    return {
      uid,
      id: p.requestId,
      url: String(request.url || ""),
      method: request.method || "GET",
      type: p.type || "Other",
      group: groupOf(p.type),
      status: 0,
      statusText: "",
      mime: "",
      size: 0,
      start: (p.timestamp || 0) * 1000,
      end: null,
      state: "pending",
      fromCache: false,
      error: "",
      requestHeaders: request.headers || {},
      responseHeaders: {},
      postData: request.postData || "",
      initiator: p.initiator || { type: "other" },
      timing: null,
      protocol: "",
      redirected: false,
    };
  }

  /** The requests seen since the log was cleared, newest last; the oldest go past MAX. */
  class RequestLog {
    constructor() {
      this.items = [];
      this.byId = new Map();
      this.count = 0;
      this.removed = [];
    }
    get origin() {
      return this.items.length ? this.items[0].start : 0;
    }
    clear() {
      this.removed.push(...this.items.map((e) => e.uid));
      this.items = [];
      this.byId.clear();
    }
    willBeSent(p) {
      const old = this.byId.get(p.requestId);
      if (old && p.redirectResponse) {
        this.response({
          requestId: p.requestId,
          response: p.redirectResponse,
          type: old.type,
        });
        old.redirected = true;
        old.end = (p.timestamp || 0) * 1000;
        old.state = "done";
      }
      const made = entry(++this.count, p);
      this.items.push(made);
      this.byId.set(p.requestId, made);
      while (this.items.length > MAX) {
        const gone = this.items.shift();
        this.removed.push(gone.uid);
        if (this.byId.get(gone.id) === gone) this.byId.delete(gone.id);
      }
      return made;
    }
    response(p) {
      const e = this.byId.get(p.requestId);
      const r = p.response || {};
      if (!e) return null;
      e.status = r.status || 0;
      e.statusText = r.statusText || "";
      e.mime = r.mimeType || "";
      e.responseHeaders = r.headers || {};
      e.timing = r.timing || null;
      e.protocol = r.protocol || "";
      e.fromCache = !!(
        r.fromDiskCache ||
        r.fromPrefetchCache ||
        r.fromServiceWorker
      );
      if (p.type) {
        e.type = p.type;
        e.group = groupOf(p.type);
      }
      return e;
    }
    finished(p) {
      const e = this.byId.get(p.requestId);
      if (!e) return null;
      e.end = (p.timestamp || 0) * 1000;
      e.size = p.encodedDataLength || 0;
      e.state = "done";
      return e;
    }
    failed(p) {
      const e = this.byId.get(p.requestId);
      if (!e) return null;
      e.end = (p.timestamp || 0) * 1000;
      e.error = p.canceled ? "canceled" : p.errorText || "failed";
      e.state = "failed";
      return e;
    }
    cached(p) {
      const e = this.byId.get(p.requestId);
      if (e) e.fromCache = true;
      return e || null;
    }
    /** Uids dropped since the last call (so the screen can drop their rows). */
    takeRemoved() {
      return this.removed.splice(0);
    }
  }

  const formatSize = (bytes) =>
    bytes < 1000
      ? bytes + " B"
      : bytes < 1e6
        ? (bytes / 1000).toFixed(1) + " kB"
        : (bytes / 1e6).toFixed(1) + " MB";
  const formatTime = (ms) =>
    ms < 1000 ? Math.round(ms) + " ms" : (ms / 1000).toFixed(2) + " s";
  const duration = (e) =>
    e.end === null ? null : Math.max(0, e.end - e.start);

  /** "ok", "warn" (redirect or cached), "bad" (failed or an error status) or "" while waiting. */
  function tone(e) {
    if (e.state === "failed" || e.status >= 400) return "bad";
    if (e.redirected || (e.status >= 300 && e.status < 400)) return "warn";
    return e.status ? "ok" : "";
  }

  const sizeText = (e) =>
    e.fromCache
      ? "(cache)"
      : e.state === "pending"
        ? "…"
        : e.state === "failed"
          ? "—"
          : formatSize(e.size);
  const statusText = (e) =>
    e.state === "failed" ? "failed" : e.status ? String(e.status) : "…";

  function nameOf(url) {
    try {
      const u = new URL(url);
      const last = u.pathname.split("/").filter(Boolean).pop();
      return { name: (last || u.host) + u.search, host: u.host };
    } catch (error) {
      return { name: url.slice(0, 80), host: "" };
    }
  }

  /** Does `e` pass the filter ({ group, text, errors })? */
  function matches(e, filter) {
    if (filter.group !== "all" && e.group !== filter.group) return false;
    if (filter.errors && tone(e) !== "bad") return false;
    return !filter.text || e.url.toLowerCase().includes(filter.text);
  }

  /** The named parts of a request's time, in ms (parts the page did not report are left out). */
  function phases(e) {
    const t = e.timing;
    const total = duration(e);
    if (!t) return total === null ? [] : [["Total", total]];
    const span = (a, b) => (a >= 0 && b >= a ? b - a : 0);
    const queued = Math.max(0, t.requestTime * 1000 - e.start);
    const out = [
      ["Queued", queued],
      ["DNS", span(t.dnsStart, t.dnsEnd)],
      [
        "Connect",
        span(t.connectStart, t.sslStart >= 0 ? t.sslStart : t.connectEnd),
      ],
      ["TLS", span(t.sslStart, t.sslEnd)],
      ["Waiting", span(t.sendEnd, t.receiveHeadersEnd)],
    ];
    if (total !== null)
      out.push([
        "Download",
        Math.max(0, total - queued - Math.max(0, t.receiveHeadersEnd)),
      ]);
    return out.filter(([, ms]) => ms > 0);
  }

  /** Where the bar goes in the waterfall, as fractions of the whole time span. */
  function bar(e, origin, span) {
    const end = e.end === null ? origin + span : e.end;
    const left = Math.max(0, (e.start - origin) / span);
    const width = Math.max(0.004, (end - e.start) / span);
    const wait =
      e.timing && e.end !== null
        ? Math.min(
            1,
            Math.max(
              0,
              (e.timing.receiveHeadersEnd +
                (e.timing.requestTime * 1000 - e.start)) /
                (end - e.start || 1),
            ),
          )
        : 1;
    return {
      left: Math.min(left, 1),
      width: Math.min(width, 1 - Math.min(left, 1)),
      wait,
    };
  }

  const quote = (text) => "'" + String(text).replace(/'/g, "'\\''") + "'";
  const headerPairs = (e) =>
    Object.entries(e.requestHeaders).filter(
      ([name]) => !name.startsWith(":") && name.toLowerCase() !== "cookie",
    );

  function toCurl(e) {
    const parts = ["curl " + quote(e.url)];
    if (e.method !== "GET") parts.push("-X " + e.method);
    for (const [name, value] of headerPairs(e))
      parts.push("-H " + quote(name + ": " + value));
    if (e.postData) parts.push("--data-raw " + quote(e.postData));
    return parts.join(" \\\n  ");
  }

  function toFetch(e) {
    const init = {
      headers: Object.fromEntries(headerPairs(e)),
      method: e.method,
    };
    if (e.postData) init.body = e.postData;
    return (
      "fetch(" +
      JSON.stringify(e.url) +
      ", " +
      JSON.stringify(init, null, 2) +
      ");"
    );
  }

  /** Query parameters of a URL as [name, value] pairs. */
  function query(url) {
    try {
      return [...new URL(url).searchParams];
    } catch (error) {
      return [];
    }
  }

  /** A body shown as text: JSON is laid out, anything long is cut. */
  function prettyBody(text, mime) {
    const cut = (s) =>
      s.length > 100000 ? s.slice(0, 100000) + "\n… (cut)" : s;
    if (/json/i.test(mime || "") && text.length <= 100000) {
      try {
        return JSON.stringify(JSON.parse(text), null, 2);
      } catch (error) {
        return cut(text);
      }
    }
    return cut(text);
  }

  /** What the initiator says, in words: [text, url, line, column] (line and column from 1). */
  function why(e) {
    const i = e.initiator || {};
    const frame = i.stack && i.stack.callFrames && i.stack.callFrames[0];
    const kinds = {
      parser: "the page's HTML",
      script: "a script",
      preload: "a preload hint",
      other: "the browser",
    };
    if (frame && frame.url) {
      const fn = frame.functionName ? frame.functionName + "() " : "";
      return [
        "Started by " + kinds.script + ": " + fn,
        frame.url,
        frame.lineNumber + 1,
        frame.columnNumber + 1,
      ];
    }
    if (i.url)
      return [
        "Started by " + (kinds[i.type] || kinds.other) + ": ",
        i.url,
        (i.lineNumber || 0) + 1,
        1,
      ];
    return ["Started by " + (kinds[i.type] || kinds.other), "", 0, 0];
  }

  return {
    MAX,
    TYPES,
    RequestLog,
    formatSize,
    formatTime,
    duration,
    tone,
    sizeText,
    statusText,
    nameOf,
    matches,
    phases,
    bar,
    toCurl,
    toFetch,
    query,
    prettyBody,
    why,
  };
})();
