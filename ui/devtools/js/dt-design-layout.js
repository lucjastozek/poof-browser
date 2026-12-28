/* DevTools panel: the Design tab's layout rows: flow (block, row, column) with gap and alignment,
   padding, and width and height as hug, fill or fixed. */
"use strict";

const DesignLayout = (() => {
  const { px, shorthand4 } = DesignModel;
  const { row, numberRow, numberInput } = DesignRows;
  const START = ["flex-start", "start", "normal", "left"];
  const END = ["flex-end", "end", "right"];
  const SIDES = ["flex-start", "center", "flex-end"];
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

  return { sizeRow, layoutSection, spacingSection };
})();
