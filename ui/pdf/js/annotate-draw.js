/* Editing layer: drawing items as SVG. Part of annotate.js. */
"use strict";

/* ---------- drawing ---------- */
Ann.mount = (p) => {
  const svg = svgEl("svg", {
    class: "ann",
    viewBox: `0 0 ${p.w} ${p.h}`,
    preserveAspectRatio: "none",
  });
  svg.dataset.page = p.num;
  svg.addEventListener("pointerdown", onDown);
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerup", onUp);
  svg.addEventListener("pointercancel", onUp);
  svg.addEventListener("dblclick", onDouble);
  p.svg = svg;
  p.el.append(svg);
};
function drawAll() {
  V.pages.forEach((p) => draw(p.num));
}
function draw(num) {
  const p = V.pages[num - 1];
  if (!p || !p.svg) return;
  p.svg.replaceChildren();
  for (const item of Ann.items)
    if (item.page === num && (!item.editing || item.type === "replace"))
      p.svg.append(shapeFor(item));
  const hover = Ann.hover;
  if (hover && hover.run && hover.page === num && Ann.tool === "edittext") {
    const r = runBox(hover.run);
    p.svg.append(
      svgEl("rect", {
        class: "hover",
        x: r.x - 1,
        y: r.y,
        width: r.w + 2,
        height: r.h,
      }),
    );
  }
  const hi = Ann.hover;
  if (hi && hi.page === num && hi.box && Ann.tool === "editimage")
    p.svg.append(
      svgEl("rect", {
        class: "hover",
        x: hi.box.x,
        y: hi.box.y,
        width: hi.box.w,
        height: hi.box.h,
      }),
    );
  const pk = Ann.pickImg;
  if (pk && pk.page === num && Ann.tool === "editimage")
    p.svg.append(
      svgEl("rect", {
        class: "sel-box",
        x: pk.box.x - 2,
        y: pk.box.y - 2,
        width: pk.box.w + 4,
        height: pk.box.h + 4,
      }),
    );
  const s = selected();
  if (s && s.page === num && Ann.active) p.svg.append(selectionFor(s));
}
function shapeFor(item) {
  const common = {
    "data-id": item.id,
    stroke: item.color,
    "stroke-width": item.width,
    fill: "none",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  const g = svgEl("g", { "data-id": item.id });
  switch (item.type) {
    case "text": {
      const t = svgEl("text", {
        x: item.x,
        y: item.y,
        fill: item.color,
        "font-size": item.size,
        "font-family": cssFont(item),
        "font-weight": item.bold ? 700 : 400,
        "font-style": item.italic ? "italic" : "normal",
        "data-id": item.id,
        "xml:space": "preserve",
      });
      textLines(item).forEach((line, i) => {
        const span = svgEl("tspan", {
          x: item.x,
          y: item.y + item.size * (TEXT_BASELINE + i * LINE_HEIGHT),
        });
        span.textContent = line || " ";
        t.append(span);
      });
      g.append(t);
      break;
    }
    case "replace": {
      g.append(
        svgEl("rect", {
          x: item.x - 1,
          y: item.y,
          width: item.w + 2,
          height: item.h,
          fill: item.bg,
          "data-id": item.id,
        }),
      );
      if (item.editing) break;
      const t = svgEl("text", {
        x: item.x,
        y: item.base,
        fill: item.color,
        "font-size": item.size,
        "font-family": cssFont(item),
        "font-weight": item.bold ? 700 : 400,
        "font-style": item.italic ? "italic" : "normal",
        "data-id": item.id,
        "xml:space": "preserve",
      });
      t.textContent = item.text || " ";
      g.append(t);
      break;
    }
    case "cover":
      g.append(
        svgEl("rect", {
          x: item.x,
          y: item.y,
          width: item.w,
          height: item.h,
          fill: item.bg,
          "data-id": item.id,
        }),
      );
      break;
    case "redact": {
      g.append(
        svgEl("rect", {
          x: item.x,
          y: item.y,
          width: item.w,
          height: item.h,
          fill: item.color || "#e0342b",
          "fill-opacity": 0.2,
          stroke: item.color || "#e0342b",
          "stroke-width": 1.5,
          "stroke-dasharray": "5 3",
          "data-id": item.id,
        }),
      );
      if (item.h >= 9 && item.w >= 40) {
        const t = svgEl("text", {
          x: item.x + 4,
          y: item.y + Math.min(item.h - 3, 12),
          fill: item.color || "#e0342b",
          "font-size": Math.min(10, item.h - 3),
          "font-weight": 700,
          "pointer-events": "none",
        });
        t.textContent = "REDACT";
        g.append(t);
      }
      break;
    }
    case "highlight":
      g.append(
        svgEl("rect", {
          x: item.x,
          y: item.y,
          width: item.w,
          height: item.h,
          fill: item.color,
          "fill-opacity": 0.35,
          style: "mix-blend-mode:multiply",
          "data-id": item.id,
        }),
      );
      break;
    case "rect":
      g.append(
        svgEl("rect", {
          ...common,
          x: item.x,
          y: item.y,
          width: item.w,
          height: item.h,
          fill: "transparent",
        }),
      );
      break;
    case "ellipse":
      g.append(
        svgEl("ellipse", {
          ...common,
          cx: item.x + item.w / 2,
          cy: item.y + item.h / 2,
          rx: item.w / 2,
          ry: item.h / 2,
          fill: "transparent",
        }),
      );
      break;
    case "line":
    case "arrow": {
      g.append(
        svgEl("line", {
          ...common,
          "stroke-width": Math.max(item.width, 12),
          stroke: "transparent",
          x1: item.x1,
          y1: item.y1,
          x2: item.x2,
          y2: item.y2,
        }),
      );
      g.append(
        svgEl("line", {
          ...common,
          x1: item.x1,
          y1: item.y1,
          x2: item.x2,
          y2: item.y2,
        }),
      );
      if (item.type === "arrow")
        for (const [x, y] of arrowHead(item))
          g.append(
            svgEl("line", {
              ...common,
              x1: item.x2,
              y1: item.y2,
              x2: x,
              y2: y,
            }),
          );
      break;
    }
    case "draw":
      g.append(
        svgEl("polyline", {
          ...common,
          points: item.pts.map((q) => q.join(",")).join(" "),
        }),
      );
      break;
    case "image":
      g.append(
        svgEl("image", {
          href: Ann.imgs.get(item.img),
          x: item.x,
          y: item.y,
          width: item.w,
          height: item.h,
          preserveAspectRatio: "none",
          "data-id": item.id,
        }),
      );
      break;
  }
  return g;
}
/* The two barbs of an arrow head, as end points. */
function arrowHead(item) {
  const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
  const len = Math.max(10, item.width * 4);
  return [0.5, -0.5].map((d) => [
    item.x2 - len * Math.cos(angle - d),
    item.y2 - len * Math.sin(angle - d),
  ]);
}
function selectionFor(item) {
  const g = svgEl("g", { class: "sel" });
  const b = bbox(item);
  g.append(
    svgEl("rect", {
      x: b.x - 2,
      y: b.y - 2,
      width: b.w + 4,
      height: b.h + 4,
      class: "sel-box",
    }),
  );
  const k = 1 / (V.scale || 1);
  const handle = (name, x, y) =>
    g.append(
      svgEl("rect", {
        class: "sel-h",
        "data-handle": name,
        x: x - HANDLE * k,
        y: y - HANDLE * k,
        width: HANDLE * 2 * k,
        height: HANDLE * 2 * k,
      }),
    );
  if (item.type === "line" || item.type === "arrow") {
    handle("ep1", item.x1, item.y1);
    handle("ep2", item.x2, item.y2);
  } else if (!["text", "draw", "replace"].includes(item.type))
    handle("br", b.x + b.w, b.y + b.h);
  return g;
}
