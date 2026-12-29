/* DevTools panel: the Elements tree: opening and closing nodes, selecting, and showing the hovered
   node in the page. Tags are drawn in dt-elements-markup.js, editing in dt-elements-menu.js. */
"use strict";

const Elements = (() => {
  const { shownKids, tagText, VOID_TAGS } = ElementMarkup;
  const HIGHLIGHT = {
    contentColor: { r: 111, g: 168, b: 220, a: 0.66 },
    paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
    borderColor: { r: 255, g: 229, b: 153, a: 0.66 },
    marginColor: { r: 246, g: 178, b: 107, a: 0.66 },
    showInfo: true,
  };

  const views = new WeakMap();
  const openBackends = new Set();
  let treeEl;
  let selected = null;
  let highlighted = 0;

  const depthOf = (node) => (views.has(node) ? views.get(node).depth : 0);

  const expandable = (node) =>
    DomModel.hasChildren(node) &&
    !ElementMarkup.inlineText(node, depthOf(node));

  function markSel(node, on) {
    const view = views.get(node);
    if (!view) return;
    view.row.classList.toggle("sel", on);
    view.attrs.classList.toggle("sel", on);
  }

  function fillRow(node) {
    const { row, attrs } = views.get(node);
    row.textContent = "";
    attrs.textContent = "";
    attrs.hidden = true;
    const arrow = h("span", "dt-arrow" + (expandable(node) ? "" : " none"));
    arrow.append(icon("right", 12));
    row.append(arrow);
    const depth = depthOf(node);
    if (ElementMarkup.tagIsBroken(node, depth))
      ElementMarkup.drawBroken(node, row, attrs);
    else ElementMarkup.drawLine(node, row, depth);
    markSel(node, node === selected);
  }

  function build(node, depth) {
    const wrap = h("div", "dt-node");
    const row = h("div", "dt-row");
    row.style.setProperty("--dt-depth", depth);
    row.dataset.nodeId = node.id;
    row.setAttribute("role", "treeitem");
    const attrs = h("div", "dt-attrs");
    attrs.hidden = true;
    attrs.dataset.nodeId = node.id;
    attrs.style.setProperty("--dt-depth", depth);
    const kids = h("div", "dt-kids");
    const close = h("div", "dt-row dt-close");
    close.style.setProperty("--dt-depth", depth);
    close.hidden = true;
    wrap.append(row, attrs, kids, close);
    views.set(node, { wrap, row, attrs, kids, close, depth });
    fillRow(node);
    if (openBackends.has(node.backendId) && node.type !== 3) node.open = true;
    if (node.open) renderKids(node);
    return wrap;
  }

  function renderKids(node) {
    const view = views.get(node);
    if (!view) return;
    view.kids.textContent = "";
    view.close.hidden = true;
    row(node).setAttribute("aria-expanded", String(!!node.open));
    if (node.open && expandable(node)) {
      if (node.kids === null) DomModel.requestChildren(node);
      for (const child of shownKids(node))
        view.kids.append(build(child, view.depth + 1));
      if (node.type === 1 && !VOID_TAGS.has(node.local)) {
        view.close.textContent = "";
        view.close.append(h("span", "dt-arrow none"), tagText(node, true));
        view.close.hidden = false;
      }
    }
    fillRow(node);
  }

  const row = (node) => views.get(node).row;

  function toggle(node, open) {
    if (!expandable(node)) return;
    node.open = open === undefined ? !node.open : open;
    if (node.open) openBackends.add(node.backendId);
    else openBackends.delete(node.backendId);
    renderKids(node);
  }

  function expandTo(node) {
    const chain = [];
    for (let at = node.parent; at; at = at.parent) chain.unshift(at);
    for (const ancestor of chain) if (!ancestor.open) toggle(ancestor, true);
  }

  function select(node, options) {
    const previous = selected;
    selected = node;
    if (previous) markSel(previous, false);
    if (!node) {
      Design.show(null);
      return Styles.show(null);
    }
    if (options && options.reveal) expandTo(node);
    const view = views.get(node);
    if (!view) return undefined;
    markSel(node, true);
    if (options && options.reveal)
      view.row.scrollIntoView({ block: "nearest" });
    Styles.show(node);
    Design.show(node);
    ElementsTools.crumbs(node);
    cdp.send("DOM.setInspectedNode", { nodeId: node.id }).catch(() => {});
    return undefined;
  }

  function reveal(nodeId) {
    const node = DomModel.get(nodeId);
    if (node) select(node, { reveal: true });
  }

  /** Shows `objectId` (a page object that is a node) in the tree. */
  async function revealObject(objectId) {
    try {
      const reply = await cdp.send("DOM.requestNode", { objectId });
      DT.showTab("elements");
      reveal(reply.nodeId);
    } catch (error) {
      Console.add({
        level: "warning",
        text: "Cannot show that node: " + errorText(error),
      });
    }
  }

  function highlight(node) {
    const id = node ? node.id : 0;
    if (id === highlighted) return;
    highlighted = id;
    if (id)
      cdp
        .send("Overlay.highlightNode", {
          highlightConfig: HIGHLIGHT,
          nodeId: id,
        })
        .catch(() => {});
    else cdp.send("Overlay.hideHighlight", {}).catch(() => {});
  }

  /** Shows only part of a node on the page (the Layout pane's margin, border, padding or content). */
  function highlightPart(node, config) {
    highlighted = 0;
    cdp
      .send("Overlay.highlightNode", {
        highlightConfig: config,
        nodeId: node.id,
      })
      .catch(() => {});
  }

  function clearHighlight() {
    highlighted = 0;
    cdp.send("Overlay.hideHighlight", {}).catch(() => {});
  }

  /** The tree node a row, or a broken start tag's lines, belong to. */
  function nodeOfRow(target) {
    const el = target.closest && target.closest("[data-node-id]");
    return el ? DomModel.get(Number(el.dataset.nodeId)) : null;
  }

  function onKey(event) {
    if (!selected) return;
    const rows = [...treeEl.querySelectorAll(".dt-row[data-node-id]")];
    const at = rows.indexOf(row(selected));
    const go = (target) =>
      target && select(nodeOfRow(target), { reveal: true });
    if (event.key === "ArrowDown") go(rows[at + 1]);
    else if (event.key === "ArrowUp") go(rows[at - 1]);
    else if (event.key === "ArrowRight") {
      if (expandable(selected) && !selected.open) toggle(selected, true);
      else go(rows[at + 1]);
    } else if (event.key === "ArrowLeft") {
      if (selected.open) toggle(selected, false);
      else if (selected.parent) select(selected.parent, { reveal: true });
    } else if (event.key === "Delete" || event.key === "Backspace")
      ElementsMenu.remove(selected);
    else if (event.key === "z" && event.ctrlKey) {
      cdp.send(event.shiftKey ? "DOM.redo" : "DOM.undo", {}).catch(() => {});
    } else return;
    event.preventDefault();
  }

  function onChange(kind, node) {
    if (kind === "reset") {
      treeEl.textContent = "";
      selected = null;
      Styles.show(null);
      if (!node) return;
      node.open = true;
      treeEl.append(build(node, 0));
      for (const html of shownKids(node).filter(
        (child) => child.local === "html",
      )) {
        toggle(html, true);
        for (const body of shownKids(html).filter(
          (child) => child.local === "body",
        ))
          toggle(body, true);
      }
    } else if (kind === "kids") {
      if (views.has(node)) renderKids(node);
    } else if (
      (kind === "count" || kind === "attrs" || kind === "text") &&
      views.has(node)
    ) {
      fillRow(node);
      if (kind === "attrs" && node === selected) Styles.refresh();
    } else if (kind === "style" && selected && node.includes(selected.id)) {
      Styles.refresh();
    }
  }

  function init(container) {
    treeEl = container;
    treeEl.tabIndex = 0;
    treeEl.setAttribute("role", "tree");
    treeEl.setAttribute("aria-label", "Page elements");
    treeEl.addEventListener("click", (event) => {
      const node = nodeOfRow(event.target);
      if (!node) return;
      select(node);
      if (event.target.closest(".dt-arrow")) toggle(node);
    });
    treeEl.addEventListener("dblclick", (event) =>
      ElementsMenu.edit(event, nodeOfRow(event.target)),
    );
    treeEl.addEventListener("contextmenu", (event) => {
      const node = nodeOfRow(event.target);
      if (!node) return;
      event.preventDefault();
      select(node);
      ElementsMenu.menu(node, event.clientX, event.clientY);
    });
    treeEl.addEventListener("mouseover", (event) =>
      highlight(nodeOfRow(event.target)),
    );
    treeEl.addEventListener("mouseleave", () => highlight(null));
    treeEl.addEventListener("keydown", onKey);
    DomModel.onChange = onChange;
    DomModel.init();
  }

  return {
    init,
    select,
    reveal,
    revealObject,
    toggle,
    HIGHLIGHT,
    highlightPart,
    clearHighlight,
  };
})();
