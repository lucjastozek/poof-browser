/* "Dev server found" card. The browser calls __devOffer({ports}) when a local dev server answers and there
   is no Dev space yet, and __devOffer(null) once it was answered. */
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
    const offer = offerCard(
      "dev-offer",
      title,
      ports.map((p) => "localhost:" + p).join(", "),
      "code",
    );
    card = offer.card;
    const open = btn("primary sm", "Open Dev space", () => answer(true));
    const no = btn("ghost sm", "No thanks", () => answer(false));
    open.title = "Create a Dev space with a tab for each server";
    no.title = "Don't ask again (Settings > Developer can still create it)";
    offer.actions.append(open, no);
    showOfferCard(card);
  }

  window.__devOffer = (info) => {
    hide();
    if (info) show(info);
  };
})();
