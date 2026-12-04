/* DevTools panel: the Design tab's tooltips. One shared bubble that appears when the pointer (or
   keyboard focus) stays on a control for a moment, and goes away as soon as it leaves, the
   control is pressed, or the list scrolls. Content is [title, text, "css name"?], shown as text. */
"use strict";

const DesignTip = (() => {
  const DELAY = 650;
  let bubble = null;
  let timer = 0;
  let owner = null;

  function ensure() {
    if (!bubble) {
      bubble = h("div", "dt-d-tip");
      bubble.id = "dt-d-tip";
      bubble.setAttribute("role", "tooltip");
      bubble.hidden = true;
      document.body.append(bubble);
    }
    return bubble;
  }

  function hide() {
    clearTimeout(timer);
    timer = 0;
    if (bubble) bubble.hidden = true;
    if (owner) owner.removeAttribute("aria-describedby");
    owner = null;
  }

  function place(box, el) {
    const at = el.getBoundingClientRect();
    const left = Math.max(
      8,
      Math.min(at.left, window.innerWidth - box.offsetWidth - 8),
    );
    let top = at.bottom + 6;
    if (top + box.offsetHeight > window.innerHeight - 8)
      top = Math.max(8, at.top - box.offsetHeight - 6);
    box.style.left = left + "px";
    box.style.top = top + "px";
  }

  function show(el, content, focusTarget) {
    const box = ensure();
    box.textContent = "";
    box.append(h("b", null, content[0]), h("div", null, content[1]));
    if (content[2])
      box.append(h("div", "dt-d-tip-css", "In code: " + content[2]));
    box.hidden = false;
    place(box, el);
    if (focusTarget) {
      focusTarget.setAttribute("aria-describedby", "dt-d-tip");
      owner = focusTarget;
    }
  }

  /** `content` can be a function, for text that changes (it is read when the tip opens). */
  function attach(el, content) {
    const start = (event) => {
      hide();
      const focusTarget = event.type === "focusin" ? event.target : null;
      timer = setTimeout(
        () =>
          show(
            el,
            typeof content === "function" ? content() : content,
            focusTarget,
          ),
        DELAY,
      );
    };
    el.addEventListener("pointerenter", start);
    el.addEventListener("focusin", start);
    for (const type of ["pointerleave", "pointerdown", "focusout"])
      el.addEventListener(type, hide);
  }

  document.addEventListener(
    "keydown",
    (event) => event.key === "Escape" && hide(),
    true,
  );

  return { attach, hide };
})();
