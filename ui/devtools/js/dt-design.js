/* DevTools panel: the Design tab. Pick an element (the Elements tree, or Alt + click on the page),
   change it with design controls, and see it live. "Implement in code" then writes the change to
   the project's source files (localhost only); on any other site it is kept as a Boost.
   Live changes go into the element's style attribute, so closing DevTools or reloading drops them. */
"use strict";

const Design = (() => {
  const M = DesignModel;
  const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
  const STATES = [
    ["", "Default"],
    [":hover", "Hover"],
    [":active", "Active"],
    [":focus", "Focus"],
  ];
  const PAGE_COLOR_LIMIT = 64;
  const PAGE_COLOR_QUERY = `(()=>{
    const root=document.documentElement;
    if(!root)return [];
    const styles=getComputedStyle(root);
    const probe=document.createElement("span");
    probe.style.cssText="position:fixed;left:-10000px;top:-10000px;visibility:hidden;pointer-events:none";
    root.appendChild(probe);
    const colors=[];
    const seen=new Set();
    let checked=0;
    try {
      for(let i=0;i<Math.min(styles.length,2048)&&colors.length<${PAGE_COLOR_LIMIT}&&checked<512;i++){
        const name=styles.item(i);
        if(!name||name.slice(0,2)!=="--")continue;
        checked++;
        if(!/^--[a-z\\d_-]{1,60}$/i.test(name))continue;
        const value=styles.getPropertyValue(name).trim();
        if(!value||value.length>160||!CSS.supports("color",value))continue;
        probe.style.color="var("+name+")";
        const color=getComputedStyle(probe).color;
        if(!color||(value.includes("var(")&&color===styles.color)||seen.has(color))continue;
        seen.add(color);
        colors.push({name,color});
      }
    } finally {
      probe.remove();
    }
    return colors;
  })()`;
  const PAGE_COLOR_NAME = /^--[a-z\d_-]{1,60}$/i;
  const sets = new Map();
  let peekEl, headEl, rowsEl, footEl, scopeGroup, pickerButton;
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
  let pageColorVariables = [];
  let pageColorState = "idle";
  let pageColorTicket = 0;

  const attrOf = (n, name) =>
    (n.attrs.find((pair) => pair[0] === name) || [0, ""])[1];
  const value = (prop) => computed.get(prop) || "";
  const changes = () =>
    node && sets.has(node.backendId) ? sets.get(node.backendId) : null;

  function parsePageColorVariables(value) {
    if (!Array.isArray(value))
      throw new Error("The inspected page returned an invalid color list.");
    const variables = [];
    const seen = new Set();
    for (const entry of value.slice(0, PAGE_COLOR_LIMIT)) {
      if (
        !entry ||
        typeof entry.name !== "string" ||
        !PAGE_COLOR_NAME.test(entry.name) ||
        typeof entry.color !== "string" ||
        entry.color.length > 128
      )
        continue;
      const color = M.parseColor(entry.color);
      if (!color || color[3] !== 1) continue;
      const value = M.toHex(color);
      if (seen.has(value)) continue;
      seen.add(value);
      variables.push({ name: entry.name, color: value });
    }
    return variables;
  }

  function samePageColors(a, b) {
    return (
      a.length === b.length &&
      a.every(
        (entry, i) => entry.name === b[i].name && entry.color === b[i].color,
      )
    );
  }

  async function refreshPageColors() {
    const mine = ++pageColorTicket;
    try {
      const reply = await cdp.send("Runtime.evaluate", {
        expression: PAGE_COLOR_QUERY,
        returnByValue: true,
      });
      if (mine !== pageColorTicket) return;
      if (reply.exceptionDetails)
        throw new Error(reply.exceptionDetails.text || "Evaluation failed.");
      const next = parsePageColorVariables(reply.result && reply.result.value);
      const changed =
        pageColorState !== "ready" || !samePageColors(pageColorVariables, next);
      pageColorVariables = next;
      pageColorState = "ready";
      if (changed && visible && node && view === "design") render();
    } catch (error) {
      if (mine !== pageColorTicket) return;
      pageColorState = "error";
      Console.add({
        level: "warning",
        text: "Could not load website color variables: " + errorText(error),
      });
      if (visible && node && view === "design") render();
    }
  }
  function changeSet() {
    if (!sets.has(node.backendId))
      sets.set(node.backendId, new M.ChangeSet(attrOf(node, "style")));
    return sets.get(node.backendId);
  }

  /** `button.primary#id` as short text. */
  function nameOf(n) {
    const id = attrOf(n, "id");
    const classes = attrOf(n, "class").split(/\s+/).filter(Boolean).slice(0, 3);
    return (
      n.local + (id ? "#" + id : "") + classes.map((c) => "." + c).join("")
    );
  }

  /** Style writes: only the newest waits while one is in flight, so scrubbing never floods. */
  const writer = (() => {
    let pending = null;
    let busy = false;
    async function pump() {
      if (busy) return;
      busy = true;
      while (pending) {
        const entry = pending;
        pending = null;
        try {
          await cdp.send(entry.job.method, entry.job.params);
          entry.waiters.forEach((done) => done.resolve());
        } catch (error) {
          entry.waiters.forEach((done) => done.reject(error));
        }
      }
      busy = false;
    }
    return {
      send(job) {
        return new Promise((resolve, reject) => {
          if (!pending) pending = { job, waiters: [] };
          pending.job = job;
          pending.waiters.push({ resolve, reject });
          pump();
        });
      },
    };
  })();

  const writeInline = (text) =>
    writer.send(
      text === ""
        ? {
            method: "DOM.removeAttribute",
            params: { nodeId: node.id, name: "style" },
          }
        : {
            method: "DOM.setAttributeValue",
            params: { nodeId: node.id, name: "style", value: text },
          },
    );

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

  const ctx = {
    value,
    declared,
    changed: (prop) => !!(changes() && changes().has(prop)),
    set,
    setMany,
    colorVariables: () => pageColorVariables,
    colorVariablesState: () => pageColorState,
    refreshColorVariables: refreshPageColors,
    relayout: () => {},
  };

  /** The matched stylesheet rule that sets `prop`, or the best rule to add it to. */
  function ruleFor(rules, prop) {
    const names = prop === "background-color" ? [prop, "background"] : [prop];
    for (let i = rules.length - 1; i >= 0; i--) {
      const hit = rules[i].rule.style.cssProperties.find(
        (p) => names.includes(p.name) && !p.disabled && !p.implicit && p.value,
      );
      if (hit) return { entry: rules[i], name: hit.name, value: hit.value };
    }
    const withClass = rules.filter((r) =>
      r.rule.selectorList.text.includes("."),
    );
    const pick = withClass[withClass.length - 1] || rules[rules.length - 1];
    return pick ? { entry: pick, name: prop, value: "" } : null;
  }

  /** The changes grouped by the stylesheet rule they belong in. */
  function collect() {
    const groups = new Map();
    let unmapped = 0;
    const rules = ((matched && matched.matchedCSSRules) || []).filter(
      (r) =>
        r.rule.origin === "regular" &&
        r.rule.style.styleSheetId &&
        r.rule.style.range,
    );
    for (const [prop, item] of changes().items) {
      const hit = ruleFor(rules, prop);
      if (!hit) {
        unmapped += 1;
        continue;
      }
      const name =
        hit.name === "background" && !M.parseColor(hit.value)
          ? "background-color"
          : hit.name;
      const style = hit.entry.rule.style;
      const selector = hit.entry.rule.selectorList.text;
      const rule = hit.entry.rule;
      const media = !!(
        (rule.media && rule.media.length) ||
        rule.supports ||
        (rule.containerQueries && rule.containerQueries.length) ||
        (rule.layers && rule.layers.length)
      );
      const key =
        style.styleSheetId +
        ":" +
        selector +
        ":" +
        style.range.startLine +
        ":" +
        media;
      if (!groups.has(key))
        groups.set(key, {
          selector,
          sheet: StyleRules.sheetUrl(style.styleSheetId),
          sources: StyleRules.sheetSources(style.styleSheetId),
          line: style.range.startLine,
          media,
          props: [],
        });
      groups.get(key).props.push([name, item.after]);
    }
    return { rules: [...groups.values()], unmapped };
  }

  const count = async (selector) => {
    const code =
      "(()=>{try{return document.querySelectorAll(" +
      JSON.stringify(selector) +
      ").length}catch(e){return -1}})()";
    const reply = await cdp.send("Runtime.evaluate", {
      expression: code,
      returnByValue: true,
    });
    return reply.result ? reply.result.value : -1;
  };

  /** A selector that matches this element only, built from ids, classes and parents. */
  async function uniqueSelector() {
    const parts = [];
    for (
      let at = node;
      at && at.type === 1 && at.local !== "html";
      at = at.parent
    ) {
      const id = attrOf(at, "id");
      if (/^[A-Za-z][\w-]*$/.test(id)) {
        parts.unshift("#" + id);
        break;
      }
      const classes = attrOf(at, "class")
        .split(/\s+/)
        .filter((c) => /^[A-Za-z_-][\w-]*$/.test(c))
        .slice(0, 2);
      parts.unshift(at.local + classes.map((c) => "." + c).join(""));
      if ((await count(parts.join(" > "))) === 1 || parts.length >= 5) break;
    }
    return parts.join(" > ");
  }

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

  /** What is under the pointer. Always the same height, so the list below never shifts. */
  function peek(info) {
    const text = h("span", "dt-d-peek-text");
    if (!info) {
      text.append(
        node
          ? h("span", "dt-d-mono", nameOf(node))
          : h("span", "dt-d-hint", "Choose an element to edit."),
      );
    } else {
      text.append(
        h("span", "dt-d-mono", info.name),
        document.createTextNode(" "),
        h(
          "span",
          "dt-d-hint",
          info.w + " × " + info.h + " · " + info.font + " ",
        ),
      );
      const [fg, bg] = [M.parseColor(info.color), M.parseColor(info.bg)];
      if (fg && bg) {
        const ratio = M.contrast(fg, bg);
        text.append(
          h(
            "span",
            "dt-d-chip" + (ratio < 4.5 ? " warn" : ""),
            ratio + " " + M.grade(ratio),
          ),
        );
      }
      if (info.up)
        text.append(
          document.createTextNode(" "),
          h("span", "dt-d-hint", info.up + " up to the page"),
        );
    }
    peekEl.replaceChildren(pickerButton, text);
  }

  function codeView() {
    const set = changes();
    const box = h("div", "dt-d-codebox");
    if (!set || !set.size) {
      box.append(
        h("div", "dt-empty", "Change something and its code shows here."),
      );
      return box;
    }
    const { rules } = collect();
    const text = rules.length
      ? rules
          .map(
            (r) =>
              r.selector +
              " {\n" +
              r.props.map(([n, v]) => "  " + n + ": " + v + ";").join("\n") +
              "\n}",
          )
          .join("\n\n")
      : set.asCss(nameOf(node));
    const copy = h("button", "dt-btn", "Copy");
    copy.type = "button";
    copy.addEventListener("click", () => copyText(text));
    box.append(h("pre", "dt-d-code", text), copy);
    return box;
  }

  function setScope(next) {
    scope = next;
    for (const button of scopeGroup.children) {
      const active = button.dataset.value === scope;
      button.classList.toggle("on", active);
      button.setAttribute("aria-pressed", String(active));
    }
    updateFoot();
  }

  function scopeControl() {
    const wrap = h("div", "dt-d-scope");
    scopeGroup = DesignRows.segmented(
      [
        ["all", "Every element like this"],
        ["one", "Just this one"],
      ],
      scope,
      setScope,
      "Apply changes to",
    );
    scopeGroup.classList.add("dt-d-scope-options");
    DesignTip.attach(scopeGroup, M.HELP.scope);
    wrap.append(scopeGroup);
    return wrap;
  }

  function viewControl() {
    const group = h("div", "dt-d-seg dt-d-views");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Panel view");
    for (const [id, label, iconName] of [
      ["design", "Design", "paint-brush"],
      ["code", "Code", "code"],
    ]) {
      const button = h("button", "dt-d-seg-btn" + (id === view ? " on" : ""));
      button.type = "button";
      button.dataset.value = id;
      button.title = label;
      button.setAttribute("aria-label", label + " view");
      button.setAttribute("aria-pressed", String(id === view));
      button.append(icon(iconName));
      button.addEventListener("click", () => {
        view = id;
        render();
      });
      group.append(button);
    }
    DesignTip.attach(group, [M.HELP.view[0], M.HELP.view[1]]);
    return group;
  }

  function renderHead() {
    const active = document.activeElement;
    const focusValue =
      active && headEl.contains(active) && active.dataset
        ? active.dataset.value
        : "";
    const focusGroup =
      active && headEl.contains(active) && active.parentElement
        ? active.parentElement.getAttribute("aria-label")
        : "";
    const items = [];
    scopeGroup = null;
    if (node) {
      items.push(scopeControl());
      const states = DesignRows.segmented(
        STATES,
        forced,
        async (id) => {
          forced = id;
          await cdp
            .send("CSS.forcePseudoState", {
              nodeId: node.id,
              forcedPseudoClasses: id ? [id.slice(1)] : [],
            })
            .catch(() => {});
          if (await refreshStyles(ticket)) render();
        },
        "Preview state",
      );
      states.classList.add("dt-d-states");
      DesignTip.attach(states, [M.HELP.state[0], M.HELP.state[1]]);
      const controls = h("div", "dt-d-controls");
      controls.append(states, viewControl());
      items.push(controls);
    }
    headEl.replaceChildren(...items);
    if (focusValue) {
      for (const group of headEl.querySelectorAll(".dt-d-seg")) {
        if (group.getAttribute("aria-label") !== focusGroup) continue;
        const button = [...group.children].find(
          (item) => item.dataset.value === focusValue,
        );
        if (button) button.focus({ preventScroll: true });
      }
    }
  }

  function updateFoot() {
    const active = document.activeElement;
    const activeLabel =
      active && footEl.contains(active)
        ? active.getAttribute("aria-label") || active.textContent
        : "";
    const n = changes() ? changes().size : 0;
    const note = status
      ? h("span", "dt-d-count" + (status.bad ? " bad" : ""), status.text)
      : null;
    if (note) {
      note.setAttribute("role", "status");
      note.setAttribute("aria-live", "polite");
      note.setAttribute("aria-atomic", "true");
      note.tabIndex = -1;
      note.title = status.text;
    }
    const actions = h("div", "dt-d-actions");
    if (status && status.undo) {
      const undo = h("button", "dt-btn", "Undo");
      undo.type = "button";
      undo.addEventListener("click", () => {
        post({ t: "undo" });
        undo.disabled = true;
      });
      actions.append(undo);
    }
    const button = (text, tip, onClick, cls) => {
      const el = h("button", "dt-btn" + (cls ? " " + cls : ""), text);
      el.type = "button";
      el.disabled = !n;
      if (onClick) el.addEventListener("click", onClick);
      DesignTip.attach(el, tip);
      return el;
    };
    const hold = button("Hold to compare", M.HELP.compare);
    let comparing = false;
    const compare = (on) => {
      if (comparing === on || !node || !changes() || !changes().size) return;
      comparing = on;
      hold.setAttribute("aria-pressed", String(on));
      writeInline(
        on ? changes().withoutChanges() : changes().withChanges(),
      ).catch(reportWriteError);
    };
    hold.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      hold.setPointerCapture(event.pointerId);
      compare(true);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
      hold.addEventListener(type, () => compare(false));
    hold.addEventListener("keydown", (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) compare(true);
    });
    hold.addEventListener("keyup", (event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        compare(false);
      }
    });
    hold.addEventListener("blur", () => compare(false));
    const reset = button("Reset", M.HELP.reset, async () => {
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
        flash(
          "Could not refresh the element styles: " + errorText(error),
          true,
        );
      }
    });
    const writesCode = local && scope === "all";
    const go = button(
      (writesCode ? "Implement in code" : "Keep as Boost") +
        " (" +
        n +
        (n === 1 ? " change)" : " changes)"),
      () => {
        if (!writesCode) {
          return scope === "one"
            ? [
                M.HELP.boost[0],
                "Keeps only this element's changes in a Boost for this site.",
              ]
            : M.HELP.boost;
        }
        return project
          ? [
              M.HELP.implement[0],
              "Writes changes for every matching element into " +
                project.name +
                " (" +
                project.folder +
                ").",
            ]
          : M.HELP.implement;
      },
      implement,
      "primary",
    );
    go.classList.add("dt-d-action");
    if (n) actions.append(hold, reset, go);
    const content = [];
    if (note) content.push(note);
    if (actions.children.length) content.push(actions);
    footEl.replaceChildren(...content);
    if (activeLabel) {
      const buttons = [...footEl.querySelectorAll("button")];
      const restore = buttons.find(
        (item) =>
          (item.getAttribute("aria-label") || item.textContent) ===
            activeLabel && !item.disabled,
      );
      const target =
        restore ||
        buttons.find((item) => item.textContent === "Undo" && !item.disabled) ||
        note ||
        (scopeGroup && scopeGroup.children[0]) ||
        pickerButton;
      if (target) target.focus({ preventScroll: true });
    }
  }

  /** Redraws the panel for the current element without moving what the user is looking at:
      the new rows replace the old ones in one step, and scroll position and focus are kept. */
  function render() {
    const scroll = rowsEl.scrollTop;
    const active = document.activeElement;
    const label =
      active && rowsEl.contains(active)
        ? active.getAttribute("aria-label")
        : "";
    renderHead();
    const next = document.createDocumentFragment();
    if (!node)
      next.append(h("div", "dt-empty", "Choose an element to start editing."));
    else if (view === "code") next.append(codeView());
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

  function plainChanges() {
    return [...changes().items].map(([prop, item]) => ({
      label: M.label(prop),
      css: prop,
      before: item.before,
      after: item.after,
    }));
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
    const { rules, unmapped } = collect();
    const affected = await Promise.all(
      rules.map((r) => count(r.selector).catch(() => -1)),
    );
    const id = ++planId;
    if (rules.length) post({ t: "plan", id, rules });
    DesignReview.open({
      id,
      mode: rules.length ? "code" : "none",
      scope,
      changes: plainChanges(),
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
        ? collect().rules.map((rule) => ({
            selector: rule.selector,
            props: rule.props,
          }))
        : [];
    const targetScope = rules.length ? scope : "one";
    if (!rules.length)
      rules.push({ selector: await uniqueSelector(), props: changedProps });
    const css = rules
      .map(
        (rule) =>
          rule.selector +
          " {\n" +
          rule.props
            .map(([name, value]) => "  " + name + ": " + value + ";")
            .join("\n") +
          "\n}",
      )
      .join("\n\n");
    DesignReview.open({
      mode: "boost",
      scope: targetScope,
      changes: plainChanges(),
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
      pageColorTicket++;
      pageColorVariables = [];
      pageColorState = "idle";
      forced = "";
      peek(null);
      if (visible) {
        refreshPageColors();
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
    refreshPageColors();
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
      refreshPageColors();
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
