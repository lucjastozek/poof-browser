/* DevTools panel: showing values (protocol RemoteObjects) the way a console does: a one-line
   summary, and objects that open into their properties on demand. */
"use strict";

const VALUE_CLIP = 200;
const PROPERTY_ROWS_MAX = 500;
const clip = (text, max) =>
  text.length > max ? text.slice(0, max) + "…" : text;

function quote(text) {
  return (
    "'" +
    text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n") +
    "'"
  );
}

/** The inline text of a property in an object preview (`valuePreview` is a nested preview). */
function previewValue(prop) {
  if (prop.valuePreview) return previewObject(prop.valuePreview);
  if (prop.type === "string") return quote(clip(prop.value, 40));
  if (prop.type === "function") return "ƒ";
  if (prop.subtype === "null") return "null";
  return String(prop.value);
}

/** `{a: 1, b: 'x'}`, `(3) [1, 2, 3]`, `Map(1) {'k' => 2}` from the protocol's object preview. */
function previewObject(preview) {
  const isList =
    preview.subtype === "array" || preview.subtype === "typedarray";
  const items = [];
  for (const entry of preview.entries || []) {
    const value = previewValue(entry.value || {});
    items.push(entry.key ? previewValue(entry.key) + " => " + value : value);
  }
  for (const prop of preview.properties || []) {
    items.push(
      isList ? previewValue(prop) : prop.name + ": " + previewValue(prop),
    );
  }
  if (preview.overflow) items.push("…");
  const body = items.join(", ");
  const description = preview.description || "Object";
  if (isList) {
    const count = /\((\d+)\)/.exec(description);
    return (count ? "(" + count[1] + ") " : "") + "[" + body + "]";
  }
  return description === "Object"
    ? "{" + body + "}"
    : description + " {" + body + "}";
}

/** `ƒ name(a, b)` or `class A`, from a function's source text. */
function functionSummary(description) {
  const head = (description || "").split("{")[0].trim();
  if (/^class\b/.test(head)) return head;
  return "ƒ " + head.replace(/^(async\s+)?function\*?\s*/, "$1");
}

function summaryText(object) {
  switch (object.type) {
    case "string":
      return quote(clip(object.value, VALUE_CLIP));
    case "undefined":
      return "undefined";
    case "number":
    case "boolean":
      return String(
        object.value !== undefined ? object.value : object.unserializableValue,
      );
    case "bigint":
      return object.description || String(object.unserializableValue);
    case "symbol":
      return object.description;
    case "function":
      return functionSummary(object.description);
    default:
  }
  if (object.subtype === "null") return "null";
  if (object.preview) return previewObject(object.preview);
  return object.description || object.className || "Object";
}

function valueKind(object) {
  if (object.subtype === "null") return "null";
  if (object.subtype === "node") return "node";
  if (object.subtype === "error") return "error";
  return object.type;
}

/** One value as a single inline element. */
function valueEl(object, topLevel) {
  const element = h("span", "dt-v dt-v-" + valueKind(object));
  if (topLevel && object.type === "string") {
    element.textContent = object.value;
  } else if (object.subtype === "error" && object.description) {
    element.textContent = object.description.split("\n")[0];
  } else {
    element.textContent = summaryText(object);
  }
  if (object.subtype === "node" && object.objectId) {
    element.title = "Show in Elements";
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      DT.revealNode(object.objectId);
    });
  }
  return element;
}

const canOpen = (object) =>
  !!object.objectId &&
  (object.type === "object" || object.type === "function") &&
  object.subtype !== "null" &&
  object.subtype !== "node";

/** A value with a label in front of it; objects can be opened to show their properties. */
function valueTree(object, label) {
  const row = h("div", "dt-line");
  if (label) row.append(label);
  row.append(valueEl(object));
  if (!canOpen(object)) return row;
  const root = h("div", "dt-tree");
  const head = h("div", "dt-tree-head");
  const arrow = h("span", "dt-arrow");
  arrow.append(icon("chevron", 10));
  head.append(arrow, row);
  const kids = h("div", "dt-tree-kids");
  kids.hidden = true;
  let loaded = false;
  head.addEventListener("click", () => {
    kids.hidden = !kids.hidden;
    root.classList.toggle("open", !kids.hidden);
    if (!kids.hidden && !loaded) {
      loaded = true;
      loadProperties(object, kids);
    }
  });
  root.append(head, kids);
  return root;
}

function keyLabel(name, dim) {
  const label = h("span", dim ? "dt-key dt-dim" : "dt-key", name);
  label.append(h("span", "dt-colon", ": "));
  return label;
}

function propertyRow(prop) {
  const label = keyLabel(prop.name, prop.enumerable === false);
  if (prop.value) return valueTree(prop.value, label);
  const row = h("div", "dt-line");
  row.append(
    label,
    h("span", "dt-v dt-v-accessor", prop.get ? "(...)" : "undefined"),
  );
  row.title = prop.get
    ? "Getter: not run, it could change the page"
    : "No getter";
  return row;
}

async function loadProperties(object, into) {
  into.append(h("div", "dt-dim", "…"));
  try {
    const result = await cdp.send("Runtime.getProperties", {
      objectId: object.objectId,
      ownProperties: true,
      generatePreview: true,
    });
    into.textContent = "";
    const props = result.result || [];
    for (const prop of props.slice(0, PROPERTY_ROWS_MAX))
      into.append(propertyRow(prop));
    if (props.length > PROPERTY_ROWS_MAX) {
      into.append(
        h("div", "dt-dim", "… " + (props.length - PROPERTY_ROWS_MAX) + " more"),
      );
    }
    for (const internal of result.internalProperties || []) {
      if (internal.value)
        into.append(valueTree(internal.value, keyLabel(internal.name, true)));
    }
  } catch (error) {
    into.textContent = "";
    into.append(h("div", "dt-err", errorText(error)));
  }
}
