/* DevTools panel: the Design tab's controls. CSS names stay in the row tooltips; changes go
   through `ctx` (see dt-design.js). */
"use strict";

const DesignRows = (() => {
  const { px, parseColor, toHex, shorthand4 } = DesignModel;
  const START = ["flex-start", "start", "normal", "left"];
  const END = ["flex-end", "end", "right"];
  const SIDES = ["flex-start", "center", "flex-end"];
  const openColors = new Set();
  const round = (n) => Math.round(n * 100) / 100;
  const fitInput = (input, minSize = 4) => {
    input.size = Math.max(minSize, input.value.length + 1);
  };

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

  /** Dragging the label sideways changes the number, like in design tools. */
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

  /** A row with one number: `read` gives the shown number, `write(n, live)` applies it. */
  function numberRow(ctx, props, text, cssName, read, write, limits) {
    const input = numberInput(read(), text, limits || {}, write);
    const el = row(ctx, props, text, input, cssName);
    scrubbable(el.firstChild, input, limits || {}, write);
    return el;
  }

  function colorRow(ctx, prop, text) {
    const colorName = prop === "background-color" ? "Fill" : "Text";
    const parsed = parseColor(ctx.value(prop));
    const initial = parsed ? toHex(parsed) : "#000000";
    const shownValue = parsed && parsed[3] !== 1 ? ctx.value(prop) : initial;
    let [hue, saturation, brightness] = DesignModel.rgb2hsv(
      parseColor(initial),
    );
    brightness = Math.max(brightness, 0.2);
    const wrap = h("div", "dt-d-color");
    const swatch = h("button", "dt-d-swatch");
    swatch.type = "button";
    swatch.style.backgroundColor = initial;
    swatch.setAttribute(
      "aria-label",
      "Choose " + colorName.toLowerCase() + " color",
    );
    swatch.setAttribute("aria-expanded", String(openColors.has(prop)));
    const hex = h("input", "dt-d-input dt-d-hex");
    hex.value = parsed && parsed[3] === 1 ? toHex(parsed) : ctx.value(prop);
    const fitHex = () => fitInput(hex, 8);
    fitHex();
    hex.setAttribute("aria-label", colorName + " color value");
    hex.addEventListener("focus", () => hex.select());
    hex.addEventListener("input", fitHex);
    hex.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") hex.blur();
    });
    hex.addEventListener("change", () => {
      const value = hex.value.trim();
      if (value && CSS.supports("color", value)) {
        const resolved = resolveHex(value);
        if (resolved) {
          [hue, saturation, brightness] = DesignModel.rgb2hsv(
            parseColor(resolved),
          );
          sync(resolved);
        }
        ctx.set(prop, value, false);
      } else hex.value = ctx.value(prop);
      fitHex();
    });

    const picker = h("div", "dt-d-color-picker");
    picker.id = "dt-d-picker-" + prop;
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", colorName + " color picker");
    picker.hidden = !openColors.has(prop);
    swatch.setAttribute("aria-controls", picker.id);
    const wheel = h("div", "dt-d-wheel");
    wheel.tabIndex = 0;
    wheel.setAttribute("role", "slider");
    wheel.setAttribute("aria-label", colorName + " color hue and saturation");
    wheel.setAttribute("aria-valuemin", "0");
    wheel.setAttribute("aria-valuemax", "360");
    const shade = h("div", "dt-d-wheel-shade");
    const knob = h("div", "dt-d-wheel-knob");
    wheel.append(shade, knob);

    const side = h("div", "dt-d-picker-side");
    const swatches = h("div", "dt-d-presets");
    const presetButtons = [];
    for (const variable of ctx.colorVariables()) {
      const preset = parseColor(variable.color);
      if (!preset) continue;
      const color = toHex(preset);
      const button = h(
        "button",
        "dt-d-preset" + (color === initial ? " on" : ""),
      );
      button.type = "button";
      button.style.backgroundColor = color;
      button.dataset.color = color;
      button.title = variable.name;
      button.setAttribute("aria-label", variable.name + " color preset");
      button.addEventListener("click", () => {
        [hue, saturation, brightness] = DesignModel.rgb2hsv(preset);
        sync(color);
        ctx.set(prop, color, false);
      });
      swatches.append(button);
      presetButtons.push(button);
    }
    if (!presetButtons.length) {
      const message =
        ctx.colorVariablesState() === "ready"
          ? "No website color variables found"
          : ctx.colorVariablesState() === "error"
            ? "Could not load website colors"
            : "Loading website colors…";
      const empty = h("span", "dt-d-presets-empty", message);
      empty.setAttribute("role", "status");
      empty.setAttribute("aria-live", "polite");
      swatches.append(empty);
    }

    const range = h("input", "dt-d-brightness");
    range.type = "range";
    range.min = "20";
    range.max = "100";
    range.setAttribute("aria-label", colorName + " color brightness");
    range.addEventListener("input", () => {
      brightness = Number(range.value) / 100;
      applyHsv(true);
    });
    range.addEventListener("change", () => ctx.set(prop, hex.value, false));
    side.append(swatches, range);
    picker.append(wheel, side);

    function sync(color) {
      const angle = (hue * Math.PI) / 180;
      const radius = 52;
      hex.value = color;
      fitHex();
      swatch.style.backgroundColor = color;
      knob.style.left = 58 + Math.sin(angle) * saturation * radius + "px";
      knob.style.top = 58 - Math.cos(angle) * saturation * radius + "px";
      knob.style.backgroundColor = color;
      shade.style.opacity = 1 - brightness;
      range.value = String(Math.round(brightness * 100));
      range.style.setProperty(
        "--c0",
        toHex(DesignModel.hsv2rgb(hue, saturation, 0.2)),
      );
      range.style.setProperty(
        "--c1",
        toHex(DesignModel.hsv2rgb(hue, saturation, 1)),
      );
      wheel.setAttribute("aria-valuenow", String(Math.round(hue)));
      wheel.setAttribute("aria-valuetext", color);
      presetButtons.forEach((button) =>
        button.classList.toggle("on", button.dataset.color === color),
      );
    }
    function applyHsv(live) {
      const color = toHex(DesignModel.hsv2rgb(hue, saturation, brightness));
      sync(color);
      ctx.set(prop, color, live);
    }
    function pick(event) {
      const rect = wheel.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      hue = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
      saturation = Math.min(1, Math.hypot(dx, dy) / (rect.width / 2));
      applyHsv(true);
    }
    wheel.addEventListener("pointerdown", (event) => {
      wheel.setPointerCapture(event.pointerId);
      pick(event);
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        wheel.removeEventListener("pointermove", pick);
        wheel.removeEventListener("pointerup", finish);
        wheel.removeEventListener("pointercancel", finish);
        wheel.removeEventListener("lostpointercapture", finish);
        ctx.set(prop, hex.value, false);
      };
      wheel.addEventListener("pointermove", pick);
      wheel.addEventListener("pointerup", finish);
      wheel.addEventListener("pointercancel", finish);
      wheel.addEventListener("lostpointercapture", finish);
    });
    wheel.addEventListener("keydown", (event) => {
      let used = true;
      if (event.key === "ArrowLeft") hue = (hue - 4 + 360) % 360;
      else if (event.key === "ArrowRight") hue = (hue + 4) % 360;
      else if (event.key === "ArrowUp")
        saturation = Math.min(1, saturation + 0.05);
      else if (event.key === "ArrowDown")
        saturation = Math.max(0, saturation - 0.05);
      else used = false;
      if (used) {
        event.preventDefault();
        applyHsv(false);
      }
    });
    swatch.addEventListener("click", () => {
      if (openColors.has(prop)) openColors.delete(prop);
      else openColors.add(prop);
      swatch.setAttribute("aria-expanded", String(openColors.has(prop)));
      picker.hidden = !openColors.has(prop);
      if (openColors.has(prop)) ctx.refreshColorVariables();
    });
    picker.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      openColors.delete(prop);
      swatch.setAttribute("aria-expanded", "false");
      picker.hidden = true;
      swatch.focus();
    });

    wrap.append(swatch, hex);
    sync(initial);
    hex.value = shownValue;
    fitHex();
    const colorRowEl = row(ctx, [prop], text, wrap, prop);
    colorRowEl.classList.add("dt-d-row-color");
    colorRowEl.append(picker);
    return colorRowEl;
  }

  function resolveHex(value) {
    const probe = h("span");
    probe.style.color = value;
    document.body.append(probe);
    const color = parseColor(getComputedStyle(probe).color);
    probe.remove();
    return color ? toHex(color) : null;
  }

  /** Hug, Fill or Fixed for width or height, from how the size is written, not its result. */
  function sizeRow(ctx, prop, text) {
    const declared = ctx.declared(prop);
    const kind = /^(|auto|fit-content|max-content|min-content)$/.test(declared)
      ? "hug"
      : declared === "100%"
        ? "fill"
        : "fixed";
    const pick = (id) => {
      const value = {
        hug: prop === "width" ? "fit-content" : "auto",
        fill: "100%",
      }[id];
      ctx.set(prop, value || ctx.value(prop), false);
      ctx.relayout();
    };
    const wrap = h("span", "dt-d-size");
    wrap.append(
      segmented(
        [
          ["hug", "Hug"],
          ["fill", "Fill"],
          ["fixed", "Fixed"],
        ],
        kind,
        pick,
      ),
    );
    if (kind === "fixed")
      wrap.append(
        numberInput(px(ctx.value(prop)), text, { min: 0 }, (n, live) =>
          ctx.set(prop, n + "px", live),
        ),
      );
    return row(
      ctx,
      [prop],
      text,
      wrap,
      prop === "width" ? "width" : "height",
      "width",
    );
  }

  const place = (v) =>
    START.includes(v) ? 0 : v === "center" ? 1 : END.includes(v) ? 2 : -1;

  function alignRow(ctx, column) {
    const justify = place(ctx.value("justify-content"));
    const items = ctx.value("align-items");
    const align = items === "normal" || items === "stretch" ? -1 : place(items);
    const grid = h("div", "dt-d-align");
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const [j, a] = column ? [r, c] : [c, r];
        const cell = h(
          "button",
          "dt-d-cell" + (j === justify && a === align ? " on" : ""),
        );
        cell.type = "button";
        const vertical = ["top", "center", "bottom"][a];
        const horizontal = ["left", "center", "right"][j];
        cell.setAttribute("aria-label", "Align " + vertical + " " + horizontal);
        cell.setAttribute("aria-pressed", String(j === justify && a === align));
        cell.addEventListener("click", () => {
          ctx.setMany(
            new Map([
              ["justify-content", SIDES[j]],
              ["align-items", SIDES[a]],
            ]),
          );
          ctx.relayout();
        });
        grid.append(cell);
      }
    }
    return row(
      ctx,
      ["justify-content", "align-items"],
      "Align",
      grid,
      "align-items",
      "justify-content",
    );
  }

  function layoutSection(ctx, section) {
    const display = ctx.value("display");
    const flex = /flex/.test(display);
    const column = ctx.value("flex-direction").startsWith("column");
    const mode = flex
      ? column
        ? "column"
        : "row"
      : display === "block"
        ? "block"
        : "";
    const pick = (id) => {
      const inline = display.startsWith("inline");
      const changes = new Map([
        ["display", id === "block" ? "block" : inline ? "inline-flex" : "flex"],
      ]);
      if (id !== "block") changes.set("flex-direction", id);
      ctx.setMany(changes);
      ctx.relayout();
    };
    section.append(
      row(
        ctx,
        ["display", "flex-direction"],
        "Flow",
        segmented(
          [
            ["block", "Block"],
            ["row", "Row"],
            ["column", "Column"],
          ],
          mode,
          pick,
        ),
        "display",
        "display",
      ),
    );
    if (!flex) return;
    const gapProp = column ? "row-gap" : "column-gap";
    section.append(
      numberRow(
        ctx,
        ["gap"],
        "Gap",
        "gap",
        () => px(ctx.value(gapProp)),
        (n, live) => ctx.set("gap", n + "px", live),
      ),
      alignRow(ctx, column),
    );
  }

  function spacingSection(ctx, section) {
    const side = (name) => px(ctx.value("padding-" + name));
    const set = (vertical, horizontal) => (n, live) => {
      const v = vertical ? n : side("top");
      const hz = vertical ? side("left") : n;
      ctx.set(
        "padding",
        shorthand4(v, hz, vertical ? n : side("bottom"), hz),
        live,
      );
    };
    section.append(
      numberRow(
        ctx,
        ["padding"],
        "Vertical",
        "padding",
        () => side("top"),
        set(true, false),
      ),
      numberRow(
        ctx,
        ["padding"],
        "Horizontal",
        "padding",
        () => side("left"),
        set(false, true),
      ),
    );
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
      colorRow(ctx, "background-color", "Fill"),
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
          ctx.relayout();
        }),
        "font-weight",
      ),
      colorRow(ctx, "color", "Color"),
    );
  }

  /** All sections as a fragment. `ctx` is what dt-design.js offers (value, set, ...). */
  function build(ctx) {
    const out = document.createDocumentFragment();
    const sections = [
      ["Layout", layoutSection],
      ["Padding", spacingSection],
      [
        "Size",
        (c, s) =>
          s.append(
            sizeRow(c, "width", "Width"),
            sizeRow(c, "height", "Height"),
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

  return { build, segmented };
})();
