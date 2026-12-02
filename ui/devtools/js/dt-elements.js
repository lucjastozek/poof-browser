/* DevTools panel: the Elements tab's DOM tree: drawing, opening and closing nodes, selecting,
   and showing the hovered node in the page. Editing and the toolbar are in dt-elements-tools.js. */
"use strict";

const Elements = (() => {
  const VOID_TAGS = new Set(
    "area base br col embed hr img input link meta param source track wbr".split(
      " ",
    ),
  );
  const ATTR_CLIP = 300;
  const TEXT_CLIP = 200;
  const INLINE_TEXT_MAX = 80;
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

  const visible = (node) => !(node.type === 3 && !node.value.trim());
  const shownKids = (node) => DomModel.childList(node).filter(visible);

  /** The one short text child an element is drawn with inline, like `<p>text</p>`. */
  function inlineText(node) {
    const kids = node.kids && shownKids(node);
    const only =
      kids && kids.length === 1 && DomModel.childList(node).length === 1
        ? kids[0]
        : null;
    return only && only.type === 3 && only.value.length <= INLINE_TEXT_MAX
      ? only
      : null;
  }

  const expandable = (node) => DomModel.hasChildren(node) && !inlineText(node);

  function attrSpans(node) {
    const spans = [];
    for (const [name, value] of node.attrs) {
      const attr = h("span", "dt-attr");
      attr.dataset.name = name;
      attr.append(h("span", "dt-an", " " + name));
      if (value !== "") {
        attr.append(document.createTextNode("="), h("span", "dt-q", '"'));
        attr.append(
          h("span", "dt-av", clip(value, ATTR_CLIP)),
          h("span", "dt-q", '"'),
        );
      }
      spans.push(attr);
    }
    return spans;
  }

  function tagText(node, closing) {
    const name = node.local || node.name.toLowerCase();
    const open = h("span", "dt-tag");
    open.append(
      document.createTextNode(closing ? "</" : "<"),
      h("span", "dt-tn", name),
    );
    if (!closing) open.append(...attrSpans(node));
    open.append(document.createTextNode(">"));
    return open;
  }

  function fillRow(node) {
    const { row } = views.get(node);
    row.textContent = "";
    const arrow = h("span", "dt-arrow" + (expandable(node) ? "" : " none"));
    arrow.append(icon("chevron", 10));
    row.append(arrow);
    const text = inlineText(node);
    switch (node.type) {
      case 1:
        row.append(tagText(node, false));
        if (text) {
          row.append(h("span", "dt-text", text.value), tagText(node, true));
        } else if (DomModel.hasChildren(node) && !node.open) {
          row.append(h("span", "dt-dim", "…"), tagText(node, true));
        }
        break;
      case 3:
        row.append(h("span", "dt-text", clip(node.value.trim(), TEXT_CLIP)));
        break;
      case 8:
        row.append(
          h(
            "span",
            "dt-comment",
            "<!-- " + clip(node.value.trim(), TEXT_CLIP) + " -->",
          ),
        );
        break;
      case 10:
        row.append(h("span", "dt-comment", "<!DOCTYPE " + node.name + ">"));
        break;
      case 11:
        row.append(
          h(
            "span",
            "dt-dim",
            "#shadow-root (" + (node.shadowType || "open") + ")",
          ),
        );
        break;
      default:
        row.append(
          h("span", "dt-dim", node.pseudo ? "::" + node.pseudo : node.name),
        );
    }
    row.classList.toggle("sel", node === selected);
  }

  function build(node, depth) {
    const wrap = h("div", "dt-node");
    const row = h("div", "dt-row");
    row.style.setProperty("--dt-depth", depth);
    row.dataset.nodeId = node.id;
    row.setAttribute("role", "treeitem");
    const kids = h("div", "dt-kids");
    const close = h("div", "dt-row dt-close");
    close.style.setProperty("--dt-depth", depth);
    close.hidden = true;
    wrap.append(row, kids, close);
    views.set(node, { wrap, row, kids, close, depth });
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
    if (previous && views.has(previous)) row(previous).classList.remove("sel");
    if (!node) return Styles.show(null);
    if (options && options.reveal) expandTo(node);
    const view = views.get(node);
    if (!view) return undefined;
    view.row.classList.add("sel");
    if (options && options.reveal)
      view.row.scrollIntoView({ block: "nearest" });
    Styles.show(node);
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

  function nodeOfRow(target) {
    const rowEl = target.closest && target.closest(".dt-row[data-node-id]");
    return rowEl ? DomModel.get(Number(rowEl.dataset.nodeId)) : null;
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
      ElementsTools.remove(selected);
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
      ElementsTools.edit(event, nodeOfRow(event.target)),
    );
    treeEl.addEventListener("contextmenu", (event) => {
      const node = nodeOfRow(event.target);
      if (!node) return;
      event.preventDefault();
      select(node);
      ElementsTools.menu(node, event.clientX, event.clientY);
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
    selected: () => selected,
    render: (node) => views.has(node) && fillRow(node),
    HIGHLIGHT,
    shownKids,
  };
})();
