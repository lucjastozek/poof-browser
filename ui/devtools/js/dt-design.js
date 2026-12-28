/* DevTools panel: the Design tab's controller. Pick an element, change it with the design controls
   and see it live (through its style attribute, so a reload drops it). "Implement in code" writes
   the change to the project's files (localhost only); elsewhere it is kept as a Boost. The parts
   are in dt-design-head, -foot, -rows, -layout, -color, -code, -writer and -page-colors. */
"use strict";

const Design = (() => {
  const M = DesignModel;
  const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
  const sets = new Map();
  let peekEl, headEl, rowsEl, footEl, pickerButton;
  let status = null;
  let project = null;
  let node = null;
  let computed = new Map();
  let matched = null;
  let visible = false;
  let ticket = 0;
  let view = "design";
  let scope = "all";
  let forced = "";
  let local = false;
  let planId = 0;
  let undoTimer = 0;

  const attrOf = DesignCode.attrOf;
  const value = (prop) => computed.get(prop) || "";
  const changes = () =>
    node && sets.has(node.backendId) ? sets.get(node.backendId) : null;

  function changeSet() {
    if (!sets.has(node.backendId))
      sets.set(node.backendId, new M.ChangeSet(attrOf(node, "style")));
    return sets.get(node.backendId);
  }

  const writeInline = (text) => StyleWriter.inline(node, text);
  const peek = (info) => DesignHead.peek(peekEl, pickerButton, node, info);

  /** What a property was before the first change, in the same form the change will have. */
  const side = (name) => M.px(value("padding-" + name));
  const BEFORE = {
    padding: () =>
      M.shorthand4(side("top"), side("right"), side("bottom"), side("left")),
    "border-radius": () => M.toPx(M.px(value("border-top-left-radius"))),
    gap: () => M.toPx(M.px(value("column-gap"))),
  };
  const before = (prop) => (BEFORE[prop] ? BEFORE[prop]() : value(prop));

  async function refreshStyles(mine) {
    const [c, m] = await Promise.all([
      cdp.send("CSS.getComputedStyleForNode", { nodeId: node.id }),
      cdp.send("CSS.getMatchedStylesForNode", { nodeId: node.id }),
    ]);
    if (mine !== ticket) return false;
    computed = new Map(c.computedStyle.map((p) => [p.name, p.value]));
    matched = m;
    return true;
  }

  function declared(prop) {
    const own = M.parseDecls(changeSet().inline).find(
      (pair) => pair[0] === prop,
    );
    if (own) return own[1];
    const rules = (matched && matched.matchedCSSRules) || [];
    for (let i = rules.length - 1; i >= 0; i--) {
      const hit = rules[i].rule.style.cssProperties.find(
        (p) => p.name === prop && !p.disabled && !p.implicit,
      );
      if (hit) return hit.value;
    }
    return "";
  }

  /** Applies several properties at once. `live` (while scrubbing) skips the refresh. */
  async function setMany(props, live) {
    if (!node) return;
    const set = changeSet();
    const previousSize = set.size;
    const mine = ticket;
    for (const [prop, next] of props) {
      const item = set.items.get(prop);
      set.set(prop, item ? item.before : before(prop), next);
    }
    const text = set.write(props);
    const done = writeInline(text);
    if (!live || set.size !== previousSize) updateFoot();
    if (live) {
      done.catch(reportWriteError);
      return;
    }
    try {
      await done;
    } catch (error) {
      reportWriteError(error);
      return;
    }
    if (mine !== ticket) return;
    try {
      if (await refreshStyles(mine)) render();
    } catch (error) {
      flash("Could not refresh the element styles: " + errorText(error), true);
    }
  }
  const set = (prop, next, live) => setMany(new Map([[prop, next]]), live);

  const repaintColors = () => {
    if (visible && node && view === "design") render();
  };

  const ctx = {
    value,
    declared,
    changed: (prop) => !!(changes() && changes().has(prop)),
    set,
    setMany,
    colorVariables: PageColors.list,
    colorVariablesState: PageColors.state,
    refreshColorVariables: () => PageColors.refresh(repaintColors),
  };

  /** One line in the footer, in place of the change count (so nothing below it moves). */
  function flash(text, bad, undo) {
    clearTimeout(undoTimer);
    status = text ? { text, bad: !!bad, undo: !!undo } : null;
    if (status && status.undo)
      undoTimer = setTimeout(
        () => {
          status = null;
          updateFoot();
        },
        30 * 60 * 1000,
      );
    updateFoot();
  }

  function reportWriteError(error) {
    flash("Could not apply the change to the page: " + errorText(error), true);
  }

  function setScope(next) {
    scope = next;
    DesignHead.paintScope(scope);
    updateFoot();
  }

  function pickView(id) {
    view = id;
    render();
  }

  async function pickState(id) {
    forced = id;
    await cdp
      .send("CSS.forcePseudoState", {
        nodeId: node.id,
        forcedPseudoClasses: id ? [id.slice(1)] : [],
      })
      .catch(() => {});
    if (await refreshStyles(ticket)) render();
  }

  function updateFoot() {
    DesignFoot.render({
      foot: footEl,
      status,
      node,
      set: changes(),
      local,
      scope,
      project,
      pickerButton,
      scopeFocus: DesignHead.firstScopeButton(),
      reportWriteError,
      writeInline,
      implement,
      onReset: resetChanges,
    });
  }

  async function resetChanges() {
    const current = changes();
    try {
      await writeInline(current.original);
    } catch (error) {
      reportWriteError(error);
      return;
    }
    current.reset();
    try {
      if (await refreshStyles(ticket)) render();
    } catch (error) {
      flash("Could not refresh the element styles: " + errorText(error), true);
    }
  }

  /** Redraws the panel for the current element; the scroll position and focus are kept. */
  function render() {
    const scroll = rowsEl.scrollTop;
    const active = document.activeElement;
    const label =
      active && rowsEl.contains(active)
        ? active.getAttribute("aria-label")
        : "";
    DesignHead.render({
      head: headEl,
      node,
      scope,
      forced,
      view,
      onScope: setScope,
      onState: pickState,
      onView: pickView,
    });
    const next = document.createDocumentFragment();
    if (!node)
      next.append(h("div", "dt-empty", "Choose an element to start editing."));
    else if (view === "code")
      next.append(DesignCode.codeView(node, changes(), matched));
    else next.append(DesignRows.build(ctx));
    rowsEl.replaceChildren(next);
    rowsEl.scrollTop = scroll;
    if (label) {
      const again = [...rowsEl.querySelectorAll("[aria-label]")].find(
        (el) => el.getAttribute("aria-label") === label,
      );
      if (again) again.focus({ preventScroll: true });
    }
    updateFoot();
  }

  async function refreshAll() {
    const mine = ++ticket;
    if (!node) return render();
    try {
      if (await refreshStyles(mine)) render();
    } catch (error) {
      if (mine === ticket) {
        rowsEl.textContent = "";
        rowsEl.append(h("div", "dt-err", errorText(error)));
      }
    }
    return undefined;
  }

  async function implement() {
    if (!node || !changes() || !changes().size) return;
    if (!local || scope === "one") {
      try {
        return await keepAsBoost();
      } catch (error) {
        flash("Could not prepare the Boost: " + errorText(error), true);
        return;
      }
    }
    const { rules, unmapped } = DesignCode.collect(matched, changes().items);
    const affected = await Promise.all(
      rules.map((r) => DesignCode.count(r.selector).catch(() => -1)),
    );
    const id = ++planId;
    if (rules.length) post({ t: "plan", id, rules });
    DesignReview.open({
      id,
      mode: rules.length ? "code" : "none",
      scope,
      changes: DesignCode.plainChanges(changes()),
      rules,
      affected,
      unmapped,
      boost: keepAsBoost,
    });
    return undefined;
  }

  async function keepAsBoost() {
    const changedProps = [...changes().items].map(([name, item]) => [
      name,
      item.after,
    ]);
    const rules =
      scope === "all"
        ? DesignCode.collect(matched, changes().items).rules.map((rule) => ({
            selector: rule.selector,
            props: rule.props,
          }))
        : [];
    const targetScope = rules.length ? scope : "one";
    if (!rules.length)
      rules.push({
        selector: await DesignCode.uniqueSelector(node),
        props: changedProps,
      });
    const css = rules
      .map((rule) => M.cssBlock(rule.selector, rule.props))
      .join("\n\n");
    DesignReview.open({
      mode: "boost",
      scope: targetScope,
      changes: DesignCode.plainChanges(changes()),
      rules,
      css,
    });
  }

  function onWritten(result) {
    const verb = result.undone ? "Undone in " : "Written to ";
    const text = result.ok
      ? verb + result.files.join(", ") + "."
      : result.why || "Nothing was written.";
    if (result.ok && !result.undone && node && changes())
      changes().items.clear();
    flash(text, !result.ok, result.ok && !result.undone);
  }

  const onBoosted = (result) =>
    flash(
      result.ok
        ? "Kept as a Boost for " +
            result.host +
            ". Change it in Settings › Boosts."
        : result.why || "Could not save the Boost.",
      !result.ok,
    );

  /** Native code found the project folder that serves this localhost page. */
  function onProject(info) {
    project = info && info.folder ? info : null;
  }

  async function detectOrigin() {
    try {
      const reply = await cdp.send("Runtime.evaluate", {
        expression: "location.origin",
        returnByValue: true,
      });
      local = LOCAL.test((reply.result && reply.result.value) || "");
    } catch (error) {
      local = false;
    }
    project = null;
    if (local) post({ t: "detect", sheets: StyleRules.sheetUrls() });
    updateFoot();
  }

  function build(root) {
    peekEl = h("div", "dt-d-peek");
    pickerButton = ElementsTools.createPickerButton(
      "Pick an element on the page (Ctrl+Shift+C)",
    );
    pickerButton.classList.add("dt-d-picker-button");
    pickerButton.title = "";
    DesignTip.attach(pickerButton, M.HELP.pick);
    headEl = h("div", "dt-d-head");
    rowsEl = h("div", "dt-d-rows");
    footEl = h("div", "dt-d-foot");
    rowsEl.addEventListener("scroll", () => DesignTip.hide());
    root.append(peekEl, headEl, rowsEl, footEl);
    Lens.init(peek);
    cdp.on("DOM.documentUpdated", () => {
      sets.clear();
      node = null;
      PageColors.reset();
      forced = "";
      peek(null);
      if (visible) {
        PageColors.refresh(repaintColors);
        detectOrigin();
        render();
      }
    });
    peek(null);
    render();
  }

  function setVisible(on) {
    if (on === visible) return undefined;
    visible = on;
    if (!on) return Lens.destroy();
    Lens.install();
    PageColors.refresh(repaintColors);
    detectOrigin();
    return refreshAll();
  }

  function show(next) {
    if (node && forced)
      cdp
        .send("CSS.forcePseudoState", {
          nodeId: node.id,
          forcedPseudoClasses: [],
        })
        .catch(() => {});
    forced = "";
    let target = next;
    while (target && target.type !== 1) target = target.parent;
    node = target || null;
    peek(null);
    if (visible) refreshAll();
  }

  function reset() {
    sets.clear();
    node = null;
    forced = "";
    if (visible) {
      Lens.install();
      PageColors.refresh(repaintColors);
      detectOrigin();
      render();
    }
  }

  return {
    build,
    setVisible,
    show,
    reset,
    onPlan: (r) => DesignReview.fill(r),
    onWritten,
    onBoosted,
    onProject,
  };
})();
