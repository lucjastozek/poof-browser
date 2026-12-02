/* Forms: moving between fields and the form bar. Part of forms.js. */
"use strict";

/* ---------- moving between fields ---------- */
function onFieldKey(e, w) {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const multiline = e.target.tagName === "TEXTAREA";
  if (
    e.key === "Tab" ||
    (e.key === "Enter" && !multiline && e.target.type !== "checkbox")
  ) {
    if (!Forms.order.length) return;
    e.preventDefault();
    e.stopPropagation();
    stepField(w, e.shiftKey ? -1 : 1);
  } else if (e.key === "Escape") {
    e.stopPropagation();
    e.target.blur();
    scrollBox().focus({ preventScroll: true });
  } else e.stopPropagation(); // typing must not trigger viewer shortcuts
}
function stepField(from, dir) {
  const n = Forms.order.length;
  let at = Forms.order.findIndex(
    (x) => x.id === from.id || (x.kind === "radio" && x.name === from.name),
  );
  if (at < 0) at = 0;
  focusField(Forms.order[(at + dir + n) % n]);
}
const fieldBox = (w) => {
  const boxes = [...document.querySelectorAll(".fw")].filter((b) =>
    w.kind === "radio" ? b.dataset.name === w.name : b.dataset.fid === w.id,
  );
  return (
    (w.kind === "radio" && boxes.find((b) => b.__ctl.checked)) ||
    boxes[0] ||
    null
  );
};
async function focusField(w) {
  const doc = V.doc;
  let box = fieldBox(w);
  if (!box) {
    const p = V.pages[w.page - 1];
    const frac = clamp(
      (natural(p).h - (w.rect[3] / p.h) * natural(p).h) / natural(p).h - 0.12,
      0,
      1,
    );
    goToPage(w.page, frac);
    for (let i = 0; i < 80 && !box && V.doc === doc; i++) {
      await sleep(40);
      box = fieldBox(w);
    }
  }
  if (!box || V.doc !== doc) return;
  const r = box.getBoundingClientRect();
  const b = scrollBox().getBoundingClientRect();
  if (r.top < b.top + 70 || r.bottom > b.bottom - 90)
    box.scrollIntoView({ block: "center" });
  box.__ctl.focus({ preventScroll: true });
  if (box.__ctl.select) box.__ctl.select();
}
function nextRequired(dir = 1) {
  const todo = Forms.order.filter(
    (w) => Forms.names.get(w.name)?.req && formEmpty(w.name),
  );
  if (!todo.length) return toast("All required fields are filled.");
  const cur = document.activeElement?.closest?.(".fw");
  const pos = cur ? Forms.order.findIndex((x) => x.id === cur.dataset.fid) : -1;
  const ahead =
    dir > 0
      ? todo.find((w) => Forms.order.indexOf(w) > pos)
      : [...todo].reverse().find((w) => Forms.order.indexOf(w) < pos);
  focusField(ahead || todo[dir > 0 ? 0 : todo.length - 1]);
}

/* ---------- the bar ---------- */
function showFormBar() {
  if (!Forms.bar) {
    const bar = el("div", "formbar");
    bar.id = "formbar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Form");
    Forms.sum = el("span", "fb-sum");
    Forms.req = el("span", "fb-req");
    Forms.nextReq = btn(
      "Next required",
      "list-check",
      () => nextRequired(1),
      "small",
    );
    bar.append(
      el("b", "", "Form"),
      Forms.sum,
      Forms.req,
      iconBtn("up", "Previous field", () =>
        stepField(currentField() || Forms.order[0], -1),
      ),
      iconBtn("down", "Next field (Tab)", () =>
        stepField(currentField() || Forms.order[Forms.order.length - 1], 1),
      ),
      Forms.nextReq,
      btn("Save", "download-2", downloadDocument, "small primary"),
      iconBtn("close", "Hide form bar", () => (bar.hidden = true)),
    );
    $("viewer").append(bar);
    Forms.bar = bar;
  }
  Forms.bar.hidden = false;
  updateFormBar();
}
const currentField = () => {
  const id = document.activeElement?.closest?.(".fw")?.dataset.fid;
  return id ? Forms.order.find((w) => w.id === id) : null;
};
function updateFormBar() {
  if (!Forms.bar) return;
  const fields = [...Forms.names].filter(([, m]) => !m.ro);
  const filled = fields.filter(([n]) => !formEmpty(n)).length;
  const left = fields.filter(([n, m]) => m.req && formEmpty(n)).length;
  const anyReq = fields.some(([, m]) => m.req);
  Forms.sum.textContent = `${filled} of ${fields.length} filled`;
  Forms.req.textContent = left
    ? `${left} required left`
    : anyReq
      ? "Required fields done"
      : "";
  Forms.req.classList.toggle("warn", left > 0);
  Forms.nextReq.hidden = !anyReq;
  Forms.nextReq.disabled = !left;
}
