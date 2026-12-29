/* DevTools panel: DOM helpers, icons and the DevTools-protocol client. Page text is only ever
   put on screen with textContent. */
"use strict";

const $ = (id) => document.getElementById(id);

function h(tag, cls, text) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (text != null) element.textContent = text;
  return element;
}

const ICON_NS = "http://www.w3.org/2000/svg";
const iconTemplates = new Map();

function icon(name, size) {
  const px = size || 14;
  const svg = document.createElementNS(ICON_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", px);
  svg.setAttribute("height", px);
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");

  let template = iconTemplates.get(name);
  if (!template && MINGCUTE_ICONS[name]) {
    const parsed = new DOMParser().parseFromString(
      `<svg xmlns="${ICON_NS}">${MINGCUTE_ICONS[name]}</svg>`,
      "image/svg+xml",
    );
    template = document.importNode(parsed.documentElement, true);
    iconTemplates.set(name, template);
  }
  if (template)
    for (const child of template.childNodes) svg.append(child.cloneNode(true));
  else console.warn("icon not embedded:", name);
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

/** A text button; `cls` adds a class beside `dt-btn`, and `onClick` gets the button. */
function textButton(text, cls, onClick) {
  const button = h("button", "dt-btn" + (cls ? " " + cls : ""), text);
  button.type = "button";
  if (onClick) button.addEventListener("click", () => onClick(button));
  return button;
}

/** A row of toggle buttons where `active` (an id) is pressed; `onPick(id)` runs on a click. */
function segmented(options, active, onPick, label) {
  const box = h("div", "dt-d-seg");
  box.setAttribute("role", "group");
  if (label) box.setAttribute("aria-label", label);
  for (const [id, text] of options) {
    const button = h(
      "button",
      "dt-d-seg-btn" + (id === active ? " on" : ""),
      text,
    );
    button.type = "button";
    button.dataset.value = id;
    button.setAttribute("aria-label", text);
    button.setAttribute("aria-pressed", String(id === active));
    button.addEventListener("click", () => onPick(id));
    box.append(button);
  }
  return box;
}

/**
 * Turns `span` into a text box. Enter calls `onEnter(value, restore)` (`restore` puts `span`
 * back, and a caller may leave the box to be replaced); Escape or leaving the box puts it back.
 */
function inlineEdit(span, initial, widthLimit, onEnter) {
  const input = h("input", "dt-inline");
  input.value = initial;
  input.style.width =
    Math.max(4, Math.min(initial.length + 2, widthLimit)) + "ch";
  const restore = () => input.replaceWith(span);
  span.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (apply) => {
    if (done) return;
    done = true;
    if (apply) onEnter(input.value, restore);
    else restore();
  };
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") finish(true);
    else if (event.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(false));
}

const post = (message) => window.ipc.postMessage(JSON.stringify(message));

/** Protocol calls go out through native code; replies and events come back through `window.__cdp`. */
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

  /** `batch` is a list of [eventName, params]. */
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

const errorText = (error) => (error && error.message) || String(error);

/** Runs `fn` at most once per frame. */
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

/** Copies text to the clipboard through a hidden text area. */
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
