/* DevTools panel: the Network tab's detail sheet. It slides in over the list when a request is
   chosen: why it was made, its headers, payload, response and timing, and what can be done with
   it (send it again, copy it as cURL or fetch). Everything from the page is shown as text. */
"use strict";

const NetworkSheet = (() => {
  const M = NetworkModel;
  const VIEWS = [
    ["headers", "Headers"],
    ["request", "Request"],
    ["response", "Response"],
    ["timing", "Timing"],
  ];
  const bodies = new Map();
  let host = null;
  let sheet = null;
  let entry = null;
  let view = "headers";
  let confirming = false;
  let note = "";

  const kv = (name, value) => {
    const row = h("div", "dt-n-kv");
    row.append(h("span", "dt-n-k", name), h("span", "dt-n-v", String(value)));
    return row;
  };

  function section(title, rows, empty) {
    const box = h("section", "dt-n-sec");
    box.append(h("div", "dt-n-title", title));
    if (rows.length) box.append(...rows);
    else box.append(h("div", "dt-n-note", empty || "None"));
    return box;
  }

  const pre = (text) => h("pre", "dt-n-code", text);

  function headersView(e) {
    const general = [
      kv("URL", e.url),
      kv("Method", e.method),
      kv("Status", e.status ? e.status + " " + e.statusText : M.statusText(e)),
    ];
    if (e.protocol) general.push(kv("Protocol", e.protocol));
    if (e.fromCache) general.push(kv("Cache", "Served from cache"));
    if (e.error) general.push(kv("Error", e.error));
    const pairs = (obj) =>
      Object.entries(obj).map(([name, value]) => kv(name, value));
    return [
      section("General", general),
      section("Response headers", pairs(e.responseHeaders)),
      section("Request headers", pairs(e.requestHeaders)),
    ];
  }

  function requestView(e) {
    const query = M.query(e.url).map(([name, value]) => kv(name, value));
    const payload = e.postData
      ? [pre(M.prettyBody(e.postData, e.requestHeaders["Content-Type"] || ""))]
      : [];
    return [
      section("Query", query, "No query parameters"),
      section("Payload", payload, "No payload"),
    ];
  }

  function responseView(e) {
    const box = h("section", "dt-n-sec");
    box.append(h("div", "dt-n-title", "Response body"));
    const known = bodies.get(e.uid);
    if (known) {
      box.append(
        known.text === null
          ? h("div", "dt-n-note", known.why)
          : pre(known.text),
      );
      return [box];
    }
    if (e.state === "pending") {
      box.append(h("div", "dt-n-note", "Not finished yet."));
      return [box];
    }
    box.append(h("div", "dt-n-note", "Loading…"));
    load(e);
    return [box];
  }

  async function load(e) {
    let result;
    try {
      const reply = await cdp.send("Network.getResponseBody", {
        requestId: e.id,
      });
      result = reply.base64Encoded
        ? {
            text: null,
            why:
              "Binary response, about " +
              M.formatSize(Math.floor((reply.body.length * 3) / 4)) +
              ".",
          }
        : { text: M.prettyBody(reply.body, e.mime) };
    } catch (error) {
      result = {
        text: null,
        why: "The body is not available (the page may have dropped it).",
      };
    }
    bodies.set(e.uid, result);
    if (bodies.size > 40) bodies.delete(bodies.keys().next().value);
    if (entry === e && view === "response") render();
  }

  function timingView(e) {
    const list = M.phases(e);
    const total = M.duration(e);
    const box = h("section", "dt-n-sec");
    box.append(
      h(
        "div",
        "dt-n-title",
        total === null ? "Timing" : "Timing · " + M.formatTime(total),
      ),
    );
    if (!list.length) {
      box.append(h("div", "dt-n-note", "No timing yet."));
      return [box];
    }
    const sum = list.reduce((a, [, ms]) => a + ms, 0);
    const strip = h("div", "dt-n-strip");
    for (const [name, ms] of list) {
      const part = h(
        "i",
        "dt-n-part " +
          (name === "Download" ? "dl" : name === "Waiting" ? "wait" : "pre"),
      );
      part.style.flexGrow = String(ms / sum);
      strip.append(part);
    }
    box.append(strip, ...list.map(([name, ms]) => kv(name, M.formatTime(ms))));
    return [box];
  }

  /** Sends the request again from the page itself (so it shows in the list like any other). */
  async function resend(e, button) {
    const safe = ["GET", "HEAD", "OPTIONS"].includes(e.method);
    if (!safe && !confirming) {
      confirming = true;
      button.textContent = "Send " + e.method + " again?";
      return;
    }
    confirming = false;
    const headers = Object.fromEntries(
      Object.entries(e.requestHeaders).filter(
        ([n]) => !n.startsWith(":") && n.toLowerCase() !== "cookie",
      ),
    );
    const init = { method: e.method, headers, credentials: "include" };
    if (e.postData && !safe) init.body = e.postData;
    const code =
      "fetch(" +
      JSON.stringify(e.url) +
      "," +
      JSON.stringify(init) +
      ").then((r) => r.status, () => 0)";
    note = "Sending…";
    render();
    try {
      const reply = await cdp.send("Runtime.evaluate", {
        expression: code,
        awaitPromise: true,
        returnByValue: true,
      });
      const status = reply.result && reply.result.value;
      note = status ? "Sent again: " + status + "." : "The request failed.";
    } catch (error) {
      note = "Could not send it: " + errorText(error);
    }
    render();
  }

  function render() {
    if (!sheet || !entry) return;
    const e = entry;
    const { name } = M.nameOf(e.url);
    const close = iconButton("cross", "Close", closeSheet);
    const status = h("span", "dt-n-status " + M.tone(e), M.statusText(e));
    const head = h("div", "dt-n-head");
    head.append(
      close,
      h("span", "dt-n-method", e.method),
      h("span", "dt-n-title-name", name),
      status,
    );
    // Swiping right on the header closes the sheet, like pulling it back.
    head.addEventListener("pointerdown", (down) => {
      const up = (event) => {
        head.removeEventListener("pointerup", up);
        if (
          event.clientX - down.clientX > 90 &&
          Math.abs(event.clientY - down.clientY) < 40
        )
          closeSheet();
      };
      head.addEventListener("pointerup", up);
    });
    const [lead, url, line, column] = M.why(e);
    const why = h("div", "dt-n-why");
    why.append(document.createTextNode(lead));
    if (url) {
      const link = h("button", "dt-n-link", url.split("/").pop() + ":" + line);
      link.type = "button";
      link.addEventListener("click", () => DT.openSource(url, line, column));
      why.append(link);
    }
    const button = (text, onClick, cls) => {
      const el = h("button", "dt-btn" + (cls ? " " + cls : ""), text);
      el.type = "button";
      el.addEventListener("click", () => onClick(el));
      return el;
    };
    const actions = h("div", "dt-n-actions");
    actions.append(
      button("Send again", (el) => resend(e, el), "primary"),
      button("Copy as cURL", () => copyText(M.toCurl(e))),
      button("Copy as fetch()", () => copyText(M.toFetch(e))),
    );
    if (note) actions.append(h("span", "dt-n-note", note));
    const tabs = DesignRows.segmented(VIEWS, view, (id) => {
      view = id;
      render();
    });
    const parts = {
      headers: headersView,
      request: requestView,
      response: responseView,
      timing: timingView,
    }[view](e);
    const body = h("div", "dt-n-body");
    body.append(...parts);
    sheet.replaceChildren(head, why, actions, tabs, body);
  }

  function closeSheet() {
    if (sheet) sheet.remove();
    sheet = null;
    entry = null;
    note = "";
    confirming = false;
    Network.deselect();
  }

  function open(e) {
    if (entry === e && sheet) return;
    entry = e;
    view = "headers";
    note = "";
    confirming = false;
    if (!sheet) {
      sheet = h("div", "dt-n-sheet");
      sheet.setAttribute("role", "dialog");
      sheet.setAttribute("aria-label", "Request details");
      sheet.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeSheet();
      });
      host.append(sheet);
    }
    render();
    sheet.querySelector(".dt-icon-btn")?.focus();
  }

  /** The chosen request changed (its response arrived): show the new state. */
  function update(e) {
    if (entry === e && sheet) render();
  }

  const isOpen = () => !!sheet;

  return {
    init: (el) => {
      host = el;
    },
    open,
    update,
    close: closeSheet,
    isOpen,
    forget: () => bodies.clear(),
  };
})();
