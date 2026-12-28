/* The colour of a space: a hue and saturation wheel, a brightness slider, the presets and a hex field. */

/* The darkest a space colour may be: darker than this is hard to tell from the sidebar's own black. */
const MIN_SPACE_BRIGHTNESS = 0.2;

/* `start` is the first colour; `onChange(skipHex)` runs after each change (skipHex is true when the
   hex field itself is being typed in, so it is not rewritten). The owner calls `paint` to redraw. */
function spaceColorPicker(start, onChange) {
  const R = 78; // half of the wheel's 156px box
  let color = "";
  let H = 0;
  let SA = 0;
  let V = 0;
  const load = (c) => {
    color = c.toLowerCase();
    [H, SA, V] = rgb2hsv(hex2rgb(color));
    V = Math.max(V, MIN_SPACE_BRIGHTNESS);
  };
  load(start);

  const wheel = el("div", "wheel");
  const shade = el("div", "shade");
  const knob = el("div", "knob");
  wheel.tabIndex = 0;
  wheel.setAttribute("role", "slider");
  wheel.setAttribute("aria-label", "Color");
  wheel.append(shade, knob);
  const sw = el("div", "swatches");
  const chromePreview = el("div", "chrome-preview");
  chromePreview.title = "Sidebar colour in this theme";
  const range = el("input");
  range.type = "range";
  range.min = 20;
  range.max = 100;
  range.setAttribute("aria-label", "Brightness");
  const hex = el("input", "inp hex");
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.setAttribute("aria-label", "Hex color");

  const fromHsv = () => {
    color = rgb2hex(hsv2rgb(H, SA, V));
    onChange();
  };
  const setHex = (c) => {
    load(c);
    onChange();
  };
  const pickAt = (e) => {
    const r = wheel.getBoundingClientRect(),
      dx = e.clientX - (r.left + R),
      dy = e.clientY - (r.top + R);
    H = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    SA = Math.min(1, Math.hypot(dx, dy) / R);
    fromHsv();
  };

  PRESETS.forEach((c) => {
    const b = el("button");
    b.type = "button";
    b.style.background = c;
    b.title = c;
    b.setAttribute("aria-label", c);
    b.onclick = () => setHex(c);
    sw.append(b);
  });
  wheel.onpointerdown = (e) => {
    wheel.setPointerCapture(e.pointerId);
    pickAt(e);
    wheel.onpointermove = pickAt;
    wheel.onpointerup = wheel.onpointercancel = () => {
      wheel.onpointermove = null;
    };
  };
  wheel.onkeydown = (e) => {
    const k = e.key;
    let used = true;
    if (k === "ArrowLeft") H = (H - 4 + 360) % 360;
    else if (k === "ArrowRight") H = (H + 4) % 360;
    else if (k === "ArrowUp") SA = Math.min(1, SA + 0.05);
    else if (k === "ArrowDown") SA = Math.max(0, SA - 0.05);
    else used = false;
    if (used) {
      e.preventDefault();
      fromHsv();
    }
  };
  range.oninput = () => {
    V = range.value / 100;
    fromHsv();
  };
  hex.oninput = () => {
    const m = hex.value.trim().replace(/^#?/, "#");
    if (/^#[0-9a-f]{6}$/i.test(m)) {
      load(m);
      onChange(true);
    }
  };
  hex.onblur = () => {
    hex.value = color;
  };

  const shadeRow = el("div", "shade-row");
  shadeRow.append(el("span", "label", "Brightness"), range);
  const previewRow = el("div", "preview-row");
  previewRow.append(el("span", "label", "Preview"), chromePreview);
  const side = el("div", "pside");
  side.append(sw, shadeRow, previewRow);
  const picker = el("div", "picker");
  picker.append(wheel, side);
  const hexRow = el("div", "row2");
  hex.style.maxWidth = "120px";
  hexRow.append(hex);

  /* Draws the picker from the current colour. */
  const paint = (skipHex) => {
    const a = (H * Math.PI) / 180;
    knob.style.left = R + Math.sin(a) * SA * R + "px";
    knob.style.top = R - Math.cos(a) * SA * R + "px";
    knob.style.background = color;
    // The box under the presets shows the sidebar chrome this colour produces in the current theme.
    chromePreview.style.background = shownChromeColor() || color;
    shade.style.opacity = 1 - V;
    range.value = Math.round(V * 100);
    range.style.setProperty("--c0", rgb2hex(hsv2rgb(H, SA, 0.2)));
    range.style.setProperty("--c1", rgb2hex(hsv2rgb(H, SA, 1)));
    if (!skipHex) hex.value = color;
    [...sw.children].forEach((b, i) =>
      b.classList.toggle("on", PRESETS[i] === color),
    );
  };

  return {
    picker,
    hexRow,
    paint,
    color: () => color,
  };
}
