/* DevTools panel: the Elements toolbar (pick an element on the page, search), and breadcrumbs. */
"use strict";

const ElementsTools = (() => {
  const pickButtons = new Set();
  let crumbsEl;
  let pickButton;
  let picking = false;
  let aiming = false;
  let inspectMode = false;
  const search = { id: "", total: 0, at: 0, label: null };

  function crumbs(node) {
    crumbsEl.textContent = "";
    const chain = [];
    for (let at = node; at; at = at.parent)
      if (at.type === 1) chain.unshift(at);
    for (const item of chain) {
      const button = h("button", "dt-crumb" + (item === node ? " on" : ""));
      button.type = "button";
      const id = (item.attrs.find((pair) => pair[0] === "id") || [])[1];
      const cls = (
        (item.attrs.find((pair) => pair[0] === "class") || [])[1] || ""
      )
        .trim()
        .split(/\s+/)[0];
      button.textContent =
        item.local + (id ? "#" + id : "") + (cls ? "." + cls : "");
      button.addEventListener("click", () =>
        Elements.select(item, { reveal: true }),
      );
      crumbsEl.append(button);
    }
    crumbsEl.scrollLeft = crumbsEl.scrollWidth;
  }

  function syncInspectMode() {
    const on = picking || aiming;
    if (inspectMode === on) return;
    inspectMode = on;
    cdp
      .send("Overlay.setInspectMode", {
        mode: on ? "searchForNode" : "none",
        highlightConfig: Elements.HIGHLIGHT,
      })
      .catch((error) => {
        if (inspectMode === on) inspectMode = null;
        Console.add({
          level: "warning",
          text: "Overlay.setInspectMode: " + errorText(error),
        });
      });
  }

  function setPicking(on) {
    picking = on;
    for (const button of pickButtons) {
      button.classList.toggle("on", on);
      button.setAttribute("aria-pressed", String(on));
    }
    syncInspectMode();
  }

  function setAiming(on) {
    aiming = on;
    syncInspectMode();
  }

  function createPickerButton(label) {
    const button = iconButton("cursor-3", label, () => setPicking(!picking));
    button.setAttribute("aria-pressed", String(picking));
    button.classList.toggle("on", picking);
    pickButtons.add(button);
    return button;
  }

  async function onPicked({ backendNodeId }) {
    setPicking(false);
    try {
      const reply = await cdp.send("DOM.pushNodesByBackendIdsToFrontend", {
        backendNodeIds: [backendNodeId],
      });
      Elements.reveal(reply.nodeIds[0]);
    } catch (error) {
      Console.add({
        level: "warning",
        text: "Cannot show that element: " + errorText(error),
      });
    }
  }

  async function runSearch(query, step) {
    if (!query) return;
    try {
      if (!search.id || search.query !== query) {
        if (search.id)
          cdp
            .send("DOM.discardSearchResults", { searchId: search.id })
            .catch(() => {});
        const found = await cdp.send("DOM.performSearch", { query });
        Object.assign(search, {
          id: found.searchId,
          total: found.resultCount,
          at: -1,
          query,
        });
      }
      if (!search.total) return (search.label.textContent = "0");
      search.at = (search.at + step + search.total) % search.total;
      const result = await cdp.send("DOM.getSearchResults", {
        searchId: search.id,
        fromIndex: search.at,
        toIndex: search.at + 1,
      });
      search.label.textContent = search.at + 1 + "/" + search.total;
      return Elements.reveal(result.nodeIds[0]);
    } catch (error) {
      search.label.textContent = "";
      return undefined;
    }
  }

  function build(toolbar, crumbsContainer) {
    crumbsEl = crumbsContainer;
    pickButton = createPickerButton(
      "Pick an element on the page (Ctrl+Shift+C)",
    );
    const box = h("input", "dt-filter");
    box.type = "search";
    box.placeholder = "Find by text, selector or XPath";
    box.setAttribute("aria-label", "Search the DOM");
    search.label = h("span", "dt-dim dt-search-n");
    box.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter")
        runSearch(box.value.trim(), event.shiftKey ? -1 : 1);
    });
    box.addEventListener("input", () => {
      search.label.textContent = "";
    });
    toolbar.append(pickButton, box, search.label);
    cdp.on("Overlay.inspectNodeRequested", onPicked);
    document.addEventListener("mousedown", (event) =>
      ElementsMenu.closeOutside(event.target),
    );
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        ElementsMenu.close();
        if (picking) setPicking(false);
      } else if (
        event.ctrlKey &&
        event.shiftKey &&
        event.key.toLowerCase() === "c"
      ) {
        event.preventDefault();
        DT.showTab("elements");
        setPicking(!picking);
      }
    });
    return box;
  }

  return {
    build,
    crumbs,
    createPickerButton,
    setAiming,
  };
})();
