/* DevTools panel: the Design tab's footer: the change count (or one status line), Hold to compare,
   Reset, and the action that writes the changes out. */
"use strict";

const DesignFoot = (() => {
  const M = DesignModel;

  /** Draws the footer from `env` (see dt-design.js). */
  function render(env) {
    const {
      foot: footEl,
      status,
      node,
      local,
      scope,
      project,
      pickerButton,
      scopeFocus,
      reportWriteError,
      writeInline,
      implement,
      onReset,
    } = env;
    const set = env.set;
    const active = document.activeElement;
    const activeLabel =
      active && footEl.contains(active)
        ? active.getAttribute("aria-label") || active.textContent
        : "";
    const n = set ? set.size : 0;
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
      if (comparing === on || !node || !set || !set.size) return;
      comparing = on;
      hold.setAttribute("aria-pressed", String(on));
      writeInline(
        on ? set.withoutChanges() : set.withChanges(),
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
    const reset = button("Reset", M.HELP.reset, onReset);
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
        scopeFocus ||
        pickerButton;
      if (target) target.focus({ preventScroll: true });
    }
  }

  return { render };
})();
