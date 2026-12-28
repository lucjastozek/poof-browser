/* settings: the keyboard shortcut editor. */

const CODE_NAMES = {
  Tab: "Tab",
  Enter: "Enter",
  Space: "Space",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  Semicolon: ";",
  Equal: "=",
  Comma: ",",
  Minus: "-",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  BracketLeft: "[",
  Backslash: "\\",
  BracketRight: "]",
  Quote: "'",
};
/* The chord key for a keyboard event, in the same spelling the browser uses. */
function chordKey(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return CODE_NAMES[code] || null;
}
const KEY_GLYPHS = { Left: "←", Right: "→", Up: "↑", Down: "↓" };

function chordNode(chord) {
  const box = el("span", "sc-chord");
  if (!chord) {
    box.append(el("span", "sc-none", "Not set"));
    return box;
  }
  chord
    .split("+")
    .forEach((k) => box.append(el("kbd", null, KEY_GLYPHS[k] || k)));
  return box;
}

/* The chord text for a key press: the modifiers that are held, then the key. */
function chordFromEvent(e, key) {
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", key]
    .filter(Boolean)
    .join("+");
}

function shortcutsPanel() {
  const host = el("div", "sc");
  let capturing = null;
  let hint = "";
  let resetTimer = 0;

  const stop = () => {
    if (!capturing) return;
    capturing = null;
    hint = "";
    removeEventListener("keydown", onKey, true);
    removeEventListener("blur", stop);
    send({ cmd: "shortcut_capture", active: false });
    paint();
  };
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return stop();
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
    if (
      (e.key === "Backspace" || e.key === "Delete") &&
      !(e.ctrlKey || e.altKey || e.shiftKey)
    ) {
      const id = capturing;
      stop();
      return send({ cmd: "set_shortcut", id, chord: "" });
    }
    const key = chordKey(e.code);
    if (!key) return;
    if (!(e.ctrlKey || e.altKey || /^F\d+$/.test(key))) {
      hint = "Include Ctrl or Alt, or use a function key.";
      return paint();
    }
    const chord = chordFromEvent(e, key);
    const id = capturing;
    stop();
    send({ cmd: "set_shortcut", id, chord });
  };
  const start = (id) => {
    if (capturing) stop();
    capturing = id;
    hint = "";
    send({ cmd: "shortcut_capture", active: true });
    addEventListener("keydown", onKey, true);
    addEventListener("blur", stop);
    paint();
  };
  window.__stopShortcutCapture = stop;

  function row(item) {
    const recording = capturing === item.id;
    const r = el("div", "sc-row");
    r.setAttribute("role", "row");
    const key = el("button", "sc-key" + (recording ? " recording" : ""));
    key.type = "button";
    key.setAttribute(
      "aria-label",
      "Shortcut for " +
        item.label +
        ": " +
        (item.chord || "not set") +
        ". Click to change.",
    );
    if (recording) {
      key.append(el("span", "sc-prompt", hint || "Press keys…"));
    } else {
      const pencil = ic("pencil", 14);
      pencil.classList.add("sc-edit");
      key.append(chordNode(item.chord), pencil);
    }
    key.onclick = () => (recording ? stop() : start(item.id));
    const reset = el("span", "sc-reset");
    if (item.chord !== item.default && !recording) {
      const b = el("button", "ib");
      b.type = "button";
      b.title =
        "Reset to default" +
        (item.default ? " (" + item.default + ")" : " (none)");
      b.setAttribute("aria-label", "Reset " + item.label + " to default");
      b.append(ic("refresh-2", 15));
      b.onclick = () => send({ cmd: "reset_shortcut", id: item.id });
      reset.append(b);
    }
    const label = el("span", "sc-label", item.label);
    label.title = item.label;
    r.append(label, key, reset);
    return r;
  }

  // Two clicks to reset everything, like the delete buttons elsewhere (no confirm() here).
  function resetAllButton() {
    const resetAll = btn("ghost sm", "Reset all", () => {
      if (!resetAll.classList.contains("sure")) {
        resetAll.classList.remove("ghost");
        resetAll.classList.add("sure", "danger");
        resetAll.textContent = "Click again to reset all";
        resetTimer = setTimeout(() => paint(), 3000);
        return;
      }
      clearTimeout(resetTimer);
      send({ cmd: "reset_shortcuts" });
    });
    resetAll.type = "button";
    return resetAll;
  }

  function paint() {
    const groups = new Map();
    (S.shortcuts || []).forEach((item) => {
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
    });
    const top = el("div", "sc-top");
    top.append(
      el(
        "p",
        "note",
        capturing
          ? "Press the new keys. Backspace removes the shortcut, Esc cancels."
          : "Click a shortcut to change it.",
      ),
      resetAllButton(),
    );
    host.replaceChildren(top);
    groups.forEach((items, group) => {
      const section = el("section", "sc-group");
      const rows = el("div", "sgroup");
      rows.append(...items.map(row));
      section.append(el("h3", null, group), rows);
      host.append(section);
    });
  }
  paint();
  host._repaint = () => {
    if (!capturing) paint();
  };
  return host;
}
