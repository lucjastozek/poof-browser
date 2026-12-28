"use strict";

/* A strip of another PDF's pages to drag into the organize grid. Click pages to select several;
   dragging one selected page drags all selected ones, in page order. */
function pageTray(host, file, onAdd) {
  const tray = el("div", "ptray");
  const head = el("div", "ptray-head");
  const label = el("span", "ptray-name", `${file.name} · ${file.pages} pages`);
  const picked = new Set();
  const strip = el("div", "ptray-strip");
  const chosen = () =>
    [...picked].sort((a, b) => a - b).map((src) => ({ src, file }));
  head.append(
    label,
    btn("Add selected", "add", () => picked.size && onAdd(chosen()), "small"),
    btn(
      "Add all",
      null,
      () =>
        onAdd(Array.from({ length: file.pages }, (_, src) => ({ src, file }))),
      "small ghost",
    ),
    iconBtn("close", "Close", () => (io.disconnect(), tray.remove())),
  );
  tray.append(head, strip);
  host.append(tray);
  const queue = [];
  let painting = false;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting && !e.target.__painted) queue.push(e.target);
      next();
    },
    { root: strip, rootMargin: "0px 300px" },
  );
  async function next() {
    if (painting) return;
    const t = queue.shift();
    if (!t) return;
    painting = true;
    try {
      const { canvas, ratio } = await renderThumb(file, t.__src, 0, 84);
      t.firstChild.style.aspectRatio = String(ratio);
      t.firstChild.replaceChildren(canvas);
      t.__painted = true;
    } catch (_) {}
    painting = false;
    next();
  }
  for (let src = 0; src < file.pages; src++) {
    const t = el("div", "ptray-tile");
    t.draggable = true;
    t.tabIndex = 0;
    t.setAttribute("role", "checkbox");
    t.setAttribute("aria-label", `Page ${src + 1} of ${file.name}`);
    t.append(el("div", "ptile-img"), el("span", "ptile-n", String(src + 1)));
    t.__src = src;
    const toggle = () => {
      picked.has(src) ? picked.delete(src) : picked.add(src);
      t.classList.toggle("sel", picked.has(src));
      t.setAttribute("aria-checked", String(picked.has(src)));
    };
    t.onclick = toggle;
    t.onkeydown = (e) =>
      (e.key === " " || e.key === "Enter") && (e.preventDefault(), toggle());
    t.ondragstart = (e) => {
      if (!picked.has(src)) toggle();
      e.dataTransfer.effectAllowed = "copy";
      e.dataTransfer.setData("text/plain", "pages");
      PageDrag.items = chosen();
    };
    t.ondragend = () => {
      PageDrag.items = null;
      picked.clear();
      strip.querySelectorAll(".sel").forEach((n) => n.classList.remove("sel"));
      document
        .querySelectorAll(".over")
        .forEach((n) => n.classList.remove("over"));
    };
    strip.append(t);
    io.observe(t);
  }
  return tray;
}
