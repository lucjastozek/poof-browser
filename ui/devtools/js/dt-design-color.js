/* DevTools panel: the Design tab's colour rows: a swatch opens a picker (a hue and saturation wheel,
   a brightness slider, and the page's own colour variables), and a hex box beside it. */
"use strict";

const DesignColor = (() => {
  const { parseColor, toHex } = DesignModel;
  const { row, fitInput } = DesignRows;
  const openColors = new Set();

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

  return { colorRow };
})();
