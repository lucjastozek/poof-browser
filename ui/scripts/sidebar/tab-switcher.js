/* The Ctrl+Tab switcher; its styles are in layout/tab-switcher.css. */
{
  const layer = el("div", "tabsw");
  layer.hidden = true;
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-label", "Switch tab");
  const panel = el("div", "tabsw-panel");
  const strip = el("div", "tabsw-strip");
  strip.setAttribute("role", "listbox");
  strip.setAttribute("aria-label", "Open tabs");
  const hint = el(
    "div",
    "tabsw-hint",
    "Keep holding Ctrl and press Tab to cycle · release to switch · Esc to cancel",
  );
  panel.append(strip, hint);
  layer.append(panel);
  document.body.append(layer);

  let timer = 0;
  const paint = (i) => {
    [...strip.children].forEach((c, n) => {
      c.classList.toggle("on", n === i);
      c.setAttribute("aria-selected", String(n === i));
    });
    const c = strip.children[i];
    if (c) {
      c.scrollIntoView({ inline: "center", block: "nearest" });
      window.__announce &&
        window.__announce(
          c.querySelector(".tabsw-ttl").textContent +
            ", " +
            (i + 1) +
            " of " +
            strip.children.length,
        );
    }
  };
  const siteOf = (t) => hostOf(t.url || "");
  function switcherArt(t) {
    const art = el("div", "tabsw-art");
    const letter = () => el("span", "ltr", siteOf(t)[0] || "•");
    if (t.favicon) {
      const img = el("img");
      img.src = t.favicon;
      img.draggable = false;
      img.onerror = () => img.replaceWith(letter());
      art.append(img);
    } else art.append(letter());
    if (t.pinned) art.append(el("span", "tabsw-pin"));
    return art;
  }

  function switcherCard(t) {
    const c = el("div", "tabsw-card" + (t.loaded ? "" : " idle"));
    c.setAttribute("role", "option");
    const title = tabName(t);
    const ttl = el("div", "tabsw-ttl", title);
    ttl.title = title;
    c.append(
      switcherArt(t),
      ttl,
      el("div", "tabsw-host", siteOf(t) + (t.loaded ? "" : " · asleep")),
    );
    c.onclick = () => send({ cmd: "switcher_pick", id: t.id });
    return c;
  }

  window.__switcher = (p) => {
    strip.replaceChildren(...p.cards.map(switcherCard));
    layer.hidden = false;
    paint(p.index);
    clearInterval(timer);
    timer = setInterval(() => send({ cmd: "switcher_poll" }), 70);
  };
  window.__switcherSelect = paint;
  window.__switcherClose = () => {
    layer.hidden = true;
    clearInterval(timer);
    timer = 0;
    strip.replaceChildren();
  };
  layer.addEventListener("pointerdown", (e) => {
    if (e.target === layer) send({ cmd: "switcher_cancel" });
  });
  addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Control" && !layer.hidden)
        send({ cmd: "switcher_commit" });
    },
    true,
  );
  addEventListener(
    "keydown",
    (e) => {
      if (layer.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        send({ cmd: "switcher_cancel" });
      } else if (e.key === "Enter") {
        e.preventDefault();
        send({ cmd: "switcher_commit" });
      }
    },
    true,
  );
}
