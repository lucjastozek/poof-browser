/* DevTools panel: small DOM helpers, icons and the DevTools-protocol client.
   Everything shown here comes from the inspected page, so it is only ever put on screen with
   textContent, never as HTML. */
"use strict";

const $ = (id) => document.getElementById(id);

/** An element with a class and, optionally, text. */
function h(tag, cls, text) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text != null) element.textContent = text;
  return element;
}

const ICONS = {
  chevron: "M9 6l6 6-6 6",
  close: "M6 6l12 12M18 6L6 18",
  pick: "M5 4l14 6-6 2-2 6zM13 13l6 6",
  clear: "M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12",
  ban: "M12 4a8 8 0 100 16 8 8 0 000-16zM6.5 6.5l11 11",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  plus: "M12 5v14M5 12h14",
  copy: "M8 8h11v11H8zM5 15V5h10",
};

function icon(name, size) {
  const px = size || 14;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", px);
  svg.setAttribute("height", px);
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", ICONS[name] || "");
  svg.append(path);
  return svg;
}

/** An icon-only button with an accessible name. */
function iconButton(name, label, onClick) {
  const button = h("button", "dt-icon-btn");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(name));
  if (onClick) button.addEventListener("click", onClick);
  return button;
}

const post = (message) => window.ipc.postMessage(JSON.stringify(message));

/** Calls to the page's DevTools protocol go out through native code; replies and events come back. */
const cdp = (() => {
  const TIMEOUT_MS = 15000;
  const waiting = new Map();
  const handlers = new Map();
  let seq = 0;

  function send(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(method + " timed out"));
      }, TIMEOUT_MS);
      waiting.set(id, { resolve, reject, timer, method });
      post({ t: "cdp", id, method, params: params || {} });
    });
  }

  function reply(id, result) {
    const call = waiting.get(id);
    if (!call) return;
    waiting.delete(id);
    clearTimeout(call.timer);
    if (!result || result.error) {
      const why = result && result.error && result.error.message;
      call.reject(new Error(why || call.method + " failed"));
    } else {
      call.resolve(result);
    }
  }

  /** `batch` is a list of [eventName, params]; native code sends them in groups. */
  function events(batch) {
    for (const [name, params] of batch) {
      for (const handler of handlers.get(name) || []) {
        try {
          handler(params || {});
        } catch (error) {
          console.error(name, error);
        }
      }
    }
  }

  function on(name, handler) {
    if (!handlers.has(name)) handlers.set(name, []);
    handlers.get(name).push(handler);
  }

  window.__cdp = { reply, events };
  return { send, on };
})();

/** Messages a rejected call can be shown with. */
const errorText = (error) => (error && error.message) || String(error);

/** Runs `fn` at most once per frame, however often it is asked for. */
function perFrame(fn) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn();
    });
  };
}

/** Copies text to the clipboard. */
function copyText(text) {
  const area = h("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  try {
    document.execCommand("copy");
  } finally {
    area.remove();
  }
}
