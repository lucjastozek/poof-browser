/* ---------- "Continue" toast ----------
   On launch, a space whose tabs were left asleep offers to wake them. One toast, bottom right,
   shown until its timer or its close button. The native side decides when to offer it. */
window.__resumeToast = (msg, space) => {
  let t = $("resume-toast");
  if (!t) {
    t = el("div");
    t.id = "resume-toast";
    t.setAttribute("role", "status");
    document.body.append(t);
  }
  const hide = () => t.classList.remove("show");
  const go = el("button", "resume-go", "Continue");
  go.type = "button";
  go.onclick = () => {
    hide();
    send({ cmd: "resume_space", id: space });
  };
  t.replaceChildren(
    el("span", "resume-msg", msg),
    go,
    ib("close", "Dismiss", hide),
  );
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(hide, 9000);
};
