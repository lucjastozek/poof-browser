/* DevTools panel: the page's DOM as the protocol reports it, kept up to date from its events.
   `DomModel.onChange(kind, node)` tells the Elements tree what to redraw. */
"use strict";

const DomModel = (() => {
  const nodes = new Map();
  let documentNode = null;
  const model = { onChange: () => {} };

  const pairs = (flat) => {
    const out = [];
    for (let i = 0; i + 1 < (flat || []).length; i += 2)
      out.push([flat[i], flat[i + 1]]);
    return out;
  };

  function make(data, parent) {
    const node = {
      id: data.nodeId,
      backendId: data.backendNodeId,
      type: data.nodeType,
      name: data.nodeName || "",
      local: data.localName || "",
      value: data.nodeValue || "",
      attrs: pairs(data.attributes),
      pseudo: data.pseudoType || "",
      shadowType: data.shadowRootType || "",
      parent,
      kids: null,
      count: data.childNodeCount || 0,
      extra: { before: [], shadow: [], content: null, after: [] },
      open: false,
    };
    nodes.set(node.id, node);
    for (const pseudo of data.pseudoElements || []) addPseudo(node, pseudo);
    for (const shadow of data.shadowRoots || [])
      node.extra.shadow.push(make(shadow, node));
    if (data.contentDocument)
      node.extra.content = make(data.contentDocument, node);
    if (data.children) {
      node.kids = data.children.map((child) => make(child, node));
      node.count = node.kids.length;
    }
    return node;
  }

  function addPseudo(host, data) {
    const side =
      data.pseudoType === "after" ? host.extra.after : host.extra.before;
    side.push(make(data, host));
  }

  /** Every child in display order: pseudo-elements, shadow root, children, frame document. */
  function childList(node) {
    const { before, shadow, content, after } = node.extra;
    return [
      ...before,
      ...shadow,
      ...(node.kids || []),
      ...(content ? [content] : []),
      ...after,
    ];
  }

  const hasChildren = (node) =>
    childList(node).length > 0 || (node.kids === null && node.count > 0);

  function forget(node) {
    nodes.delete(node.id);
    childList(node).forEach(forget);
  }

  async function loadDocument() {
    nodes.clear();
    try {
      const reply = await cdp.send("DOM.getDocument", { depth: 2 });
      documentNode = make(reply.root, null);
    } catch (error) {
      documentNode = null;
    }
    model.onChange("reset", documentNode);
  }

  function requestChildren(node) {
    if (node.kids !== null || node.count === 0) return;
    cdp
      .send("DOM.requestChildNodes", { nodeId: node.id, depth: 1 })
      .catch(() => {});
  }

  function removeFrom(list, node) {
    const at = list.indexOf(node);
    if (at >= 0) list.splice(at, 1);
  }

  function init() {
    const on = (name, handler) =>
      cdp.on("DOM." + name, (event) => {
        try {
          handler(event);
        } catch (error) {
          console.error(name, error);
        }
      });
    on("documentUpdated", loadDocument);
    on("setChildNodes", ({ parentId, nodes: list }) => {
      const parent = nodes.get(parentId);
      if (!parent) return;
      (parent.kids || []).forEach(forget);
      parent.kids = list.map((data) => make(data, parent));
      parent.count = parent.kids.length;
      model.onChange("kids", parent);
    });
    on("childNodeInserted", ({ parentNodeId, previousNodeId, node: data }) => {
      const parent = nodes.get(parentNodeId);
      if (!parent) return;
      if (parent.kids === null) {
        parent.count += 1;
        return model.onChange("count", parent);
      }
      const previous = nodes.get(previousNodeId);
      const at = previous ? parent.kids.indexOf(previous) + 1 : 0;
      parent.kids.splice(at, 0, make(data, parent));
      parent.count = parent.kids.length;
      return model.onChange("kids", parent);
    });
    on("childNodeRemoved", ({ parentNodeId, nodeId }) => {
      const parent = nodes.get(parentNodeId);
      const node = nodes.get(nodeId);
      if (!parent || !node) return;
      if (parent.kids) removeFrom(parent.kids, node);
      parent.count = Math.max(
        0,
        parent.kids ? parent.kids.length : parent.count - 1,
      );
      forget(node);
      model.onChange("kids", parent);
    });
    on("childNodeCountUpdated", ({ nodeId, childNodeCount }) => {
      const node = nodes.get(nodeId);
      if (!node) return;
      node.count = childNodeCount;
      model.onChange("count", node);
    });
    on("attributeModified", ({ nodeId, name, value }) => {
      const node = nodes.get(nodeId);
      if (!node) return;
      const attr = node.attrs.find((pair) => pair[0] === name);
      if (attr) attr[1] = value;
      else node.attrs.push([name, value]);
      model.onChange("attrs", node);
    });
    on("attributeRemoved", ({ nodeId, name }) => {
      const node = nodes.get(nodeId);
      if (!node) return;
      node.attrs = node.attrs.filter((pair) => pair[0] !== name);
      model.onChange("attrs", node);
    });
    on("characterDataModified", ({ nodeId, characterData }) => {
      const node = nodes.get(nodeId);
      if (!node) return;
      node.value = characterData;
      model.onChange("text", node);
    });
    on("shadowRootPushed", ({ hostId, root }) => {
      const host = nodes.get(hostId);
      if (!host) return;
      host.extra.shadow.push(make(root, host));
      model.onChange("kids", host);
    });
    on("shadowRootPopped", ({ hostId, rootId }) => {
      const host = nodes.get(hostId);
      const shadow = nodes.get(rootId);
      if (!host || !shadow) return;
      removeFrom(host.extra.shadow, shadow);
      forget(shadow);
      model.onChange("kids", host);
    });
    on("pseudoElementAdded", ({ parentId, pseudoElement }) => {
      const host = nodes.get(parentId);
      if (!host) return;
      addPseudo(host, pseudoElement);
      model.onChange("kids", host);
    });
    on("pseudoElementRemoved", ({ parentId, pseudoElementId }) => {
      const host = nodes.get(parentId);
      const pseudo = nodes.get(pseudoElementId);
      if (!host || !pseudo) return;
      removeFrom(host.extra.before, pseudo);
      removeFrom(host.extra.after, pseudo);
      forget(pseudo);
      model.onChange("kids", host);
    });
    on("inlineStyleInvalidated", ({ nodeIds }) =>
      model.onChange("style", nodeIds),
    );
  }

  return Object.assign(model, {
    init,
    loadDocument,
    requestChildren,
    childList,
    hasChildren,
    get: (id) => nodes.get(id),
    document: () => documentNode,
  });
})();
