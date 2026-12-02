/* DevTools panel: the side pane of the Elements tab: Styles, Computed and Layout (box model) of
   the selected element. */
"use strict";

const Styles = (() => {
  const TABS = [
    ["styles", "Styles"],
    ["computed", "Computed"],
    ["layout", "Layout"],
  ];
  let body;
  let filterBox;
  let mode = "styles";
  let current = null;
  let ticket = 0;
  const tabButtons = {};

  const round = (n) => String(Math.round(n * 10) / 10);

  async function showStyles(node, into, mine) {
    const matched = await cdp.send("CSS.getMatchedStylesForNode", {
      nodeId: node.id,
    });
    if (mine !== ticket) return;
    StyleRules.render(into, node, matched, () => refresh());
  }

  async function showComputed(node, into, mine) {
    const reply = await cdp.send("CSS.getComputedStyleForNode", {
      nodeId: node.id,
    });
    if (mine !== ticket) return;
    const needle = filterBox.value.trim().toLowerCase();
    for (const prop of reply.computedStyle) {
      if (
        !prop.value ||
        (needle &&
          !prop.name.includes(needle) &&
          !prop.value.toLowerCase().includes(needle))
      )
        continue;
      const row = h("div", "dt-prop");
      row.append(
        h("span", "dt-pn", prop.name),
        h("span", "dt-colon", ": "),
        h("span", "dt-pv", prop.value),
      );
      into.append(row);
    }
    if (!into.childNodes.length)
      into.append(h("div", "dt-empty", "Nothing matches"));
  }

  /** Space between two nested quads (8 numbers each): top, right, bottom, left. */
  const edges = (inner, outer) => [
    inner[1] - outer[1],
    outer[2] - inner[2],
    outer[5] - inner[5],
    inner[0] - outer[0],
  ];

  /** The highlight colour key of each box layer, so hovering one shows only that part on the page. */
  const PART_COLOR = {
    content: "contentColor",
    padding: "paddingColor",
    border: "borderColor",
    margin: "marginColor",
  };

  /** Hovering a layer highlights that part of the element in the page; the innermost one wins. */
  function highlightOnHover(layer, node, name) {
    layer.addEventListener("mouseover", (event) => {
      event.stopPropagation();
      const key = PART_COLOR[name];
      Elements.highlightPart(node, {
        showInfo: true,
        [key]: Elements.HIGHLIGHT[key],
      });
    });
  }

  function boxLayer(node, name, sizes, inner) {
    const layer = h("div", "dt-box dt-box-" + name);
    highlightOnHover(layer, node, name);
    layer.append(h("div", "dt-box-name", name));
    const [top, right, bottom, left] = sizes;
    for (const [side, value] of [
      ["top", top],
      ["right", right],
      ["bottom", bottom],
      ["left", left],
    ]) {
      layer.append(h("span", "dt-box-n dt-box-" + side, round(value)));
    }
    layer.append(inner);
    return layer;
  }

  async function showLayout(node, into, mine) {
    let model;
    try {
      model = (await cdp.send("DOM.getBoxModel", { nodeId: node.id })).model;
    } catch (error) {
      if (mine === ticket)
        into.append(h("div", "dt-empty", "This element has no layout"));
      return;
    }
    if (mine !== ticket) return;
    const content = h(
      "div",
      "dt-box dt-box-content",
      round(model.width) + " × " + round(model.height),
    );
    highlightOnHover(content, node, "content");
    const padding = boxLayer(
      node,
      "padding",
      edges(model.content, model.padding),
      content,
    );
    const border = boxLayer(
      node,
      "border",
      edges(model.padding, model.border),
      padding,
    );
    into.append(
      boxLayer(node, "margin", edges(model.border, model.margin), border),
    );
    into.addEventListener("mouseleave", () => Elements.clearHighlight());
  }

  function refresh() {
    if (mode === "layout") Elements.clearHighlight();
    body.textContent = "";
    filterBox.hidden = mode !== "computed";
    if (!current || current.type !== 1) {
      body.append(h("div", "dt-empty", "Select an element"));
      return;
    }
    const mine = ++ticket;
    const into = h("div", "dt-pane-body");
    body.append(into);
    const show = {
      styles: showStyles,
      computed: showComputed,
      layout: showLayout,
    }[mode];
    show(current, into, mine).catch((error) => {
      if (mine === ticket) into.append(h("div", "dt-err", errorText(error)));
    });
  }

  function setMode(next) {
    mode = next;
    for (const [id, button] of Object.entries(tabButtons)) {
      button.classList.toggle("on", id === next);
      button.setAttribute("aria-selected", String(id === next));
    }
    refresh();
  }

  function build(root) {
    const bar = h("div", "dt-subtabs");
    bar.setAttribute("role", "tablist");
    for (const [id, label] of TABS) {
      const button = h("button", "dt-subtab", label);
      button.type = "button";
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => setMode(id));
      tabButtons[id] = button;
      bar.append(button);
    }
    filterBox = h("input", "dt-filter");
    filterBox.type = "search";
    filterBox.placeholder = "Filter";
    filterBox.setAttribute("aria-label", "Filter computed styles");
    filterBox.hidden = true;
    filterBox.addEventListener("input", perFrame(refresh));
    body = h("div", "dt-side-body");
    root.append(bar, filterBox, body);
    // A write of ours already refreshes when it finishes; this one would only show the old answer.
    cdp.on(
      "CSS.styleSheetChanged",
      perFrame(() => mode === "styles" && !StyleRules.busy() && refresh()),
    );
    setMode("styles");
  }

  return {
    build,
    refresh,
    show(node) {
      current = node;
      refresh();
    },
  };
})();
