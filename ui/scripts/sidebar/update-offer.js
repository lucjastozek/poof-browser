/* "Update available" card. The browser calls __updateOffer({version}) when a newer release exists at
   startup, and __updateOffer(null) once it was answered. */
(() => {
  let card = null;

  function hide() {
    if (card) card.remove();
    card = null;
  }

  function answer(cmd) {
    hide();
    send({ cmd });
  }

  function show({ version }) {
    const title = "poof " + version + " is available";
    const offer = offerCard(
      "update-offer",
      title,
      "Restarts poof to update",
      "download-2",
    );
    card = offer.card;
    const now = btn("primary sm", "Update now", () => answer("update_accept"));
    const later = btn("ghost sm", "Later", () => answer("update_later"));
    now.title = title + ": download, install and restart";
    later.title = "Install when poof closes";
    offer.actions.append(now, later);
    showOfferCard(card);
  }

  window.__updateOffer = (info) => {
    hide();
    if (info) show(info);
  };
})();
