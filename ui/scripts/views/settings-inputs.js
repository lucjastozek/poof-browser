/* settings: the inputs for settings that are more than on/off or a few words. Each fits the kind
   of setting it edits: a stepped slider for an ordered amount, option cards for a choice that is
   easier to see than to read, and chips for picking several small things. All are plain controls
   (a range input, radio buttons, toggle buttons), so keyboard, touch and screen readers work. */

/* The choice closest to `value` (choices are [value, text] pairs), as a value string. */
const nearestChoice = (choices, value) =>
  choices.reduce((best, c) =>
    Math.abs(+c[0] - value) < Math.abs(+best[0] - value) ? c : best,
  )[0];

/* A slider that snaps to named steps. `options` are [value, text]. The page changes as the slider
   moves, but `pick(value)` runs only when it is let go or a label is clicked, so a drag saves once. */
function stepSlider(options, current, pick, label) {
  const last = Math.max(1, options.length - 1);
  const start = Math.max(
    0,
    options.findIndex(([value]) => value === current),
  );
  const wrap = el("div", "step");
  wrap.style.setProperty("--last", String(last));
  const range = el("input", "step-range");
  range.type = "range";
  range.min = "0";
  range.max = String(last);
  range.step = "1";
  range.setAttribute("aria-label", label);
  const ticks = el("div", "step-ticks");
  const tickButtons = options.map(([, text], i) => {
    const tick = el("button", "step-tick", text);
    tick.type = "button";
    tick.style.setProperty("--i", String(i));
    tick.onclick = () => {
      paint(i);
      pick(options[i][0]);
    };
    ticks.append(tick);
    return tick;
  });
  const paint = (i) => {
    range.value = String(i);
    range.style.setProperty("--p", (i / last) * 100 + "%");
    range.setAttribute("aria-valuetext", options[i][1]);
    tickButtons.forEach((t, n) => t.classList.toggle("on", n === i));
  };
  range.oninput = () => paint(+range.value);
  range.onchange = () => pick(options[+range.value][0]);
  paint(start);
  wrap.append(range, ticks);
  return wrap;
}

/* One option card: an optional preview, the title and hint, and a check that shows when chosen. */
function optionCard(option, on) {
  const card = el("button", "opt-card");
  card.type = "button";
  card.setAttribute("role", "radio");
  card.setAttribute("aria-checked", String(on));
  card.tabIndex = on ? 0 : -1;
  card.classList.toggle("on", on);
  if (option.preview) {
    const preview = el("span", "opt-preview");
    preview.append(option.preview);
    card.append(preview);
  }
  const text = el("span", "opt-text");
  text.append(el("span", "opt-title", option.title));
  if (option.hint) text.append(el("small", "opt-hint", option.hint));
  const mark = el("span", "opt-check");
  mark.setAttribute("aria-hidden", "true");
  mark.append(ic("check", 12));
  card.append(text, mark);
  return card;
}

/* A radio group of cards for a choice of a few options. `options` are {value, title, hint?,
   preview?}. Arrow keys move the choice as in any radio group; `pick(value)` runs on a change. */
function optionCards(options, current, pick, label, compact) {
  const group = el("div", compact ? "opt-grid compact" : "opt-grid");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", label);
  let picked = current;
  const cards = options.map((o) => optionCard(o, o.value === current));
  const select = (i, focus) => {
    if (focus) cards[i].focus({ preventScroll: true });
    if (options[i].value === picked) return;
    picked = options[i].value;
    cards.forEach((c, n) => {
      const on = n === i;
      c.classList.toggle("on", on);
      c.setAttribute("aria-checked", String(on));
      c.tabIndex = on ? 0 : -1;
    });
    pick(picked);
  };
  cards.forEach((card, i) => {
    card.onclick = () => select(i, false);
    card.onkeydown = (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
        e.key
      ];
      if (!step) return;
      e.preventDefault();
      select((i + step + cards.length) % cards.length, true);
    };
  });
  group.append(...cards);
  return group;
}

/* Toggle chips for picking several things at once. `options` are [key, text, hint?]; `selected` is a
   Set that the chips change in place; `pick(key, on)` is optional and runs after each click. */
function chipSet(options, selected, pick, label) {
  const group = el("div", "chips chip-set");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  options.forEach(([key, text, hint]) => {
    const chip = el("button", "chip");
    chip.type = "button";
    if (hint) chip.title = hint;
    const box = el("span", "chip-box");
    box.setAttribute("aria-hidden", "true");
    box.append(ic("check", 11));
    chip.append(box, el("span", "chip-text", text));
    const paint = (on) => {
      chip.classList.toggle("on", on);
      chip.setAttribute("aria-pressed", String(on));
    };
    paint(selected.has(key));
    chip.onclick = () => {
      const on = !selected.has(key);
      if (on) selected.add(key);
      else selected.delete(key);
      paint(on);
      if (pick) pick(key, on);
    };
    group.append(chip);
  });
  return group;
}
