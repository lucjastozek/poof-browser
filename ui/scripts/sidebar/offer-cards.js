/* The question cards that appear in the sidebar: update, dev server and password offers. */
function offerCard(id, title, detail, iconName) {
  const card = el("div");
  card.id = id;
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", title);
  const text = el("div", "pw-text");
  text.append(el("div", "pw-title", title), el("div", "pw-user", detail));
  const head = el("div", "pw-head");
  head.append(ic(iconName, 18), text);
  const actions = el("div", "pw-actions");
  card.append(head, actions);
  return { card, actions };
}

function showOfferCard(card) {
  $("side").append(card);
  // A collapsed sidebar is hidden: peek it open so the question cannot go unseen.
  if (S && S.sidebar_collapsed) send({ cmd: "sidebar_peek", open: true });
}
