/* ---------- "Dev server found" card ----------
   The browser calls __devOffer({ports}) when a local dev server answers and there is no Dev
   space yet, and __devOffer(null) once it was answered. Looks like the update card. */
(() => {
  let card = null;

  function hide() {
    if (card) card.remove();
    card = null;
  }

  function answer(accept) {
    hide();
    send({ cmd: "dev_offer", accept });
  }

  function show({ ports }) {
    const title = "Dev server found";
    card = el("div");
    card.id = "dev-offer";
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title);

    const text = el("div", "pw-text");
    text.append(
      el("div", "pw-title", title),
      el("div", "pw-user", ports.map((p) => "localhost:" + p).join(", ")),
    );
    const head = el("div", "pw-head");
    head.append(ic("code", 18), text);

    const actions = el("div", "pw-actions");
    const open = btn("primary sm", "Open Dev space", () => answer(true));
    const no = btn("ghost sm", "No thanks", () => answer(false));
    open.title = "Create a Dev space with a tab for each server";
    no.title = "Don't ask again (Settings > Developer can still create it)";
    actions.append(open, no);

    card.append(head, actions);
    $("side").append(card);
    if (S && S.sidebar_collapsed) send({ cmd: "sidebar_peek", open: true });
  }

  window.__devOffer = (info) => {
    hide();
    if (info) show(info);
  };
})();
