/* DevTools panel: the top of the Design tab: the element line (what is under the pointer, or the
   chosen element), the "Apply to" and preview-state choices, and the Design/Code switch. */
"use strict";

const DesignHead = (() => {
  const M = DesignModel;
  const STATES = [
    ["", "Default"],
    [":hover", "Hover"],
    [":active", "Active"],
    [":focus", "Focus"],
  ];
  let scopeGroup = null;

  /** The element line: what is under the pointer, or the chosen element. Same height always. */
  function peek(peekEl, pickerButton, node, info) {
    const text = h("span", "dt-d-peek-text");
    if (!info) {
      text.append(
        node
          ? h("span", "dt-d-mono", DesignCode.nameOf(node))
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

  /** The "Apply to" choice: every element like this, or just this one. */
  function scopeControl(scope, onScope) {
    const wrap = h("div", "dt-d-scope");
    scopeGroup = segmented(
      [
        ["all", "Every element like this"],
        ["one", "Just this one"],
      ],
      scope,
      onScope,
      "Apply changes to",
    );
    scopeGroup.classList.add("dt-d-scope-options");
    DesignTip.attach(scopeGroup, M.HELP.scope);
    wrap.append(scopeGroup);
    return wrap;
  }

  function viewControl(view, onView) {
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
      button.addEventListener("click", () => onView(id));
      group.append(button);
    }
    DesignTip.attach(group, [M.HELP.view[0], M.HELP.view[1]]);
    return group;
  }

  function paintScope(scope) {
    for (const button of scopeGroup.children) {
      const active = button.dataset.value === scope;
      button.classList.toggle("on", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  /** The first "Apply to" button, where focus goes when the one in use is gone. */
  const firstScopeButton = () => scopeGroup && scopeGroup.children[0];

  function render(env) {
    const { head, node, scope, forced, view } = env;
    const active = document.activeElement;
    const focusValue =
      active && head.contains(active) && active.dataset
        ? active.dataset.value
        : "";
    const focusGroup =
      active && head.contains(active) && active.parentElement
        ? active.parentElement.getAttribute("aria-label")
        : "";
    const items = [];
    scopeGroup = null;
    if (node) {
      items.push(scopeControl(scope, env.onScope));
      const states = segmented(STATES, forced, env.onState, "Preview state");
      states.classList.add("dt-d-states");
      DesignTip.attach(states, [M.HELP.state[0], M.HELP.state[1]]);
      const controls = h("div", "dt-d-controls");
      controls.append(states, viewControl(view, env.onView));
      items.push(controls);
    }
    head.replaceChildren(...items);
    if (focusValue) {
      for (const group of head.querySelectorAll(".dt-d-seg")) {
        if (group.getAttribute("aria-label") !== focusGroup) continue;
        const button = [...group.children].find(
          (item) => item.dataset.value === focusValue,
        );
        if (button) button.focus({ preventScroll: true });
      }
    }
  }

  return { peek, render, paintScope, firstScopeButton };
})();
