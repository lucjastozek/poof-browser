/* Viewer side panel: the document outline (bookmarks) as a collapsible tree. */
"use strict";

async function buildOutline(body) {
  Panels.observer?.disconnect();
  body.replaceChildren();
  body.classList.add("outline");
  if (!V.doc) return;
  const doc = V.doc;
  const items = await doc.pdf.getOutline().catch(() => null);
  if (V.doc !== doc || Panels.tab !== "outline") return;
  if (!items || !items.length)
    return body.append(el("p", "muted pad", "This document has no outline."));
  body.append(outlineList(items, 0));
}
function outlineList(items, depth) {
  const ul = el("ul", "tree");
  for (const item of items) {
    const li = el("li");
    const row = el("div", "tree-row");
    const kids = item.items && item.items.length;
    const twist = el("button", "twist");
    twist.type = "button";
    twist.setAttribute("aria-label", "Expand");
    if (kids) twist.append(ic("right", 14));
    const link = el("button", "tree-link", item.title || "Untitled");
    link.type = "button";
    link.onclick = () =>
      item.url && /^https?:/i.test(item.url)
        ? window.open(item.url)
        : goToDestination(item.dest);
    row.append(twist, link);
    li.append(row);
    if (kids) {
      const sub = outlineList(item.items, depth + 1);
      sub.hidden = true;
      li.append(sub);
      twist.onclick = () => {
        sub.hidden = !sub.hidden;
        twist.classList.toggle("open", !sub.hidden);
      };
    }
    ul.append(li);
  }
  return ul;
}
