/* DevTools panel: the Design tab's control rows: number boxes that scrub, and the appearance and
   text sections. Layout and colour rows are in dt-design-layout.js and dt-design-color.js. Changes
   go through `ctx`, which dt-design.js provides. */
"use strict";

const DesignRows = (() => {
  const { px } = DesignModel;
  const round = (n) => Math.round(n * 100) / 100;
  const fitInput = (input, minSize = 4) => {
    input.size = Math.max(minSize, input.value.length + 1);
  };

  /** A number box: arrows nudge (Shift x10, Alt x0.1), Enter applies. */
  function numberInput(
    value,
    aria,
    { min = 0, max = 9999, step = 1 },
    onChange,
  ) {
    const input = h("input", "dt-d-input");
    input.type = "text";
    input.inputMode = "decimal";
    input.value = String(round(value));
    input.setAttribute("aria-label", aria);
    const fitValue = () => fitInput(input);
    fitValue();
    const clamp = (n) => Math.max(min, Math.min(max, n));
    const commit = () => {
      const n = parseFloat(input.value);
      if (Number.isFinite(n)) onChange(clamp(n), false);
      else input.value = String(round(value));
      fitValue();
    };
    input.addEventListener("input", fitValue);
    input.addEventListener("focus", () => input.select());
    input.addEventListener("change", commit);
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") return input.blur();
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
        return undefined;
      event.preventDefault();
      const size = (event.shiftKey ? 10 : event.altKey ? 0.1 : 1) * step;
      const n = clamp(
        round(
          (parseFloat(input.value) || 0) +
            (event.key === "ArrowUp" ? size : -size),
        ),
      );
      input.value = String(n);
      fitValue();
      return onChange(n, false);
    });
    return input;
  }

  /** Dragging the label sideways changes the number, as in design tools. */
  function scrubbable(
    label,
    input,
    { min = 0, max = 9999, step = 1 },
    onChange,
  ) {
    label.classList.add("scrub");
    label.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      label.setPointerCapture(event.pointerId);
      const start = parseFloat(input.value) || 0;
      const x0 = event.clientX;
      let moved = false;
      let finished = false;
      const finish = (e, cancelled) => {
        if (finished) return;
        finished = true;
        label.removeEventListener("pointermove", move);
        label.removeEventListener("pointerup", up);
        label.removeEventListener("pointercancel", cancel);
        label.removeEventListener("lostpointercapture", cancel);
        if (moved) {
          const current = parseFloat(input.value);
          onChange(
            cancelled
              ? Number.isFinite(current)
                ? current
                : start
              : valueAt(e),
            false,
          );
        }
      };
      const valueAt = (e) => {
        const k = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * step;
        return Math.max(
          min,
          Math.min(max, round(start + Math.round((e.clientX - x0) / 2) * k)),
        );
      };
      const move = (e) => {
        moved = true;
        const n = valueAt(e);
        input.value = String(n);
        fitInput(input);
        onChange(n, true);
      };
      const up = (e) => {
        finish(e, false);
      };
      const cancel = () => finish(null, true);
      label.addEventListener("pointermove", move);
      label.addEventListener("pointerup", up);
      label.addEventListener("pointercancel", cancel);
      label.addEventListener("lostpointercapture", cancel);
    });
  }

  function row(ctx, props, text, control, cssName, helpKey) {
    const el = h("div", "dt-d-row");
    const label = h("span", "dt-d-label");
    label.append(document.createTextNode(text));
    if (props.some((prop) => ctx.changed(prop)))
      label.append(h("i", "dt-d-dot"));
    el.append(label, control);
    const help = DesignModel.HELP[helpKey || props[0]];
    if (help) DesignTip.attach(el, [help[0], help[1], cssName]);
    return el;
  }

  /** A row with one number: `read` gives the shown number, `write` applies it. */
  function numberRow(ctx, props, text, cssName, read, write, limits) {
    const input = numberInput(read(), text, limits || {}, write);
    const el = row(ctx, props, text, input, cssName);
    scrubbable(el.firstChild, input, limits || {}, write);
    return el;
  }

  const WEIGHTS = [
    ["400", "Regular"],
    ["500", "Medium"],
    ["600", "Semibold"],
    ["700", "Bold"],
  ];

  function appearanceSection(ctx, section) {
    section.append(
      numberRow(
        ctx,
        ["border-radius"],
        "Corner radius",
        "border-radius",
        () => px(ctx.value("border-top-left-radius")),
        (n, live) => ctx.set("border-radius", n + "px", live),
      ),
      numberRow(
        ctx,
        ["opacity"],
        "Opacity",
        "opacity",
        () => px(ctx.value("opacity")) * 100,
        (n, live) => ctx.set("opacity", String(round(n / 100)), live),
        { max: 100 },
      ),
      DesignColor.colorRow(ctx, "background-color", "Fill"),
    );
  }

  function textSection(ctx, section) {
    section.append(
      numberRow(
        ctx,
        ["font-size"],
        "Size",
        "font-size",
        () => px(ctx.value("font-size")),
        (n, live) => ctx.set("font-size", n + "px", live),
        { min: 1, max: 400 },
      ),
      row(
        ctx,
        ["font-weight"],
        "Weight",
        segmented(WEIGHTS, String(ctx.value("font-weight")), (id) => {
          ctx.set("font-weight", id, false);
        }),
        "font-weight",
      ),
      DesignColor.colorRow(ctx, "color", "Color"),
    );
  }

  /** All sections as a fragment. `ctx` is what dt-design.js offers (value, set, ...). */
  function build(ctx) {
    const out = document.createDocumentFragment();
    const sections = [
      ["Layout", DesignLayout.layoutSection],
      ["Padding", DesignLayout.spacingSection],
      [
        "Size",
        (c, s) =>
          s.append(
            DesignLayout.sizeRow(c, "width", "Width"),
            DesignLayout.sizeRow(c, "height", "Height"),
          ),
      ],
      ["Appearance", appearanceSection],
      ["Text", textSection],
    ];
    for (const [title, fill] of sections) {
      const section = h("section", "dt-d-section");
      const heading = h("div", "dt-d-title", title);
      heading.id = "dt-d-section-" + title.toLowerCase();
      section.setAttribute("role", "group");
      section.setAttribute("aria-labelledby", heading.id);
      section.append(heading);
      fill(ctx, section);
      out.append(section);
    }
    return out;
  }

  return { build, row, numberRow, numberInput, fitInput };
})();
