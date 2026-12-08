/* settings: the basic controls every panel is built from. Each takes a setting's current value and
   a callback; the panel decides what the change means. Stepped sliders, option cards and chips
   live in settings-inputs.js. */

/* A labelled on/off row. `change(on)` runs after the switch flips. */
function switchRow(label, hint, on, change) {
  const sw = el("button", "switch");
  sw.type = "button";
  sw.setAttribute("role", "switch");
  sw.setAttribute("aria-checked", String(!!on));
  const text = el("span", "t");
  text.append(el("span", null, label), el("small", null, hint));
  sw.append(text, el("span", "track"));
  sw.onclick = () => {
    const next = sw.getAttribute("aria-checked") !== "true";
    sw.setAttribute("aria-checked", String(next));
    change(next);
  };
  return sw;
}

/* A segmented control for a few mutually exclusive choices that read as words; `pick(value)` runs
   on click. */
function segmented(options, current, pick, label) {
  const seg = el("div", "seg");
  seg.setAttribute("role", "group");
  seg.setAttribute("aria-label", label);
  options.forEach(([value, text, icon]) => {
    const b = el("button", value === current ? "on" : "");
    b.type = "button";
    b.setAttribute("aria-pressed", String(value === current));
    if (icon) b.append(ic(icon, 15));
    b.append(el("span", null, text));
    b.onclick = () => {
      pick(value);
      [...seg.children].forEach((c, i) => {
        const on = options[i][0] === value;
        c.classList.toggle("on", on);
        c.setAttribute("aria-pressed", String(on));
      });
    };
    seg.append(b);
  });
  return seg;
}

/* One setting: its name and hint, then its control. A `stacked` row puts a wide control (a slider,
   a set of cards) under the text instead of beside it. */
function settingRow(label, hint, control, stacked) {
  const r = el("div", "srow" + (stacked ? " stacked" : ""));
  const text = el("div", "srow-t");
  text.append(el("span", "srow-name", label));
  if (hint) text.append(el("small", null, hint));
  const slot = el("div", "srow-c");
  slot.append(control);
  r.append(text, slot);
  return r;
}

/* A section whose content is one flat control (a text field and its button): no card around it. */
function bareField(label, ...children) {
  const section = field(label, ...children);
  section.classList.add("bare");
  return section;
}

/* A row of buttons (and a status line) under a section's rows. */
function actions(...items) {
  const box = el("div", "srow-actions");
  box.append(...items);
  return box;
}
