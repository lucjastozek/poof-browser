(function (prefs) {
  try {
    const ID = "__poof_reader";
    const old = document.getElementById(ID);
    if (old) {
      old.__close();
      return;
    }
    const BLOCKS = "h1,h2,h3,h4,p,li,blockquote,pre";
    const SKIP =
      "nav,aside,footer,header,form,button,select,script,style,noscript,[role=navigation],[role=complementary],[aria-hidden=true]";
    const visible = (e) => {
      const s = getComputedStyle(e);
      return s.display !== "none" && s.visibility !== "hidden";
    };
    const textLen = (e) => (e.innerText || "").length;

    function pickRoot() {
      const direct = document.querySelector("article, [role=main], main");
      if (direct && textLen(direct) > 400) return direct;
      let best = document.body,
        bestScore = 0;
      document.querySelectorAll("div, section").forEach((d) => {
        let score = 0;
        d.querySelectorAll(":scope > p").forEach((p) => {
          score += Math.min(p.innerText.length, 400);
        });
        if (score > bestScore) {
          best = d;
          bestScore = score;
        }
      });
      return best;
    }

    const root = pickRoot();
    const items = [];
    root.querySelectorAll(BLOCKS).forEach((e) => {
      if (e.closest(SKIP) || !visible(e)) return;
      if (e.tagName === "LI" && e.closest("blockquote")) return;
      const t = (e.innerText || "").replace(/\s+/g, " ").trim();
      const tag = e.tagName.toLowerCase();
      if (
        !t ||
        (tag === "p" && t.length < 20) ||
        (tag === "li" && t.length < 3)
      )
        return;
      items.push([tag, tag === "pre" ? e.innerText : t]);
    });
    const heading = (document.querySelector("h1") || {}).innerText;
    const title = (heading || document.title || "").trim();

    const dark =
      prefs.theme === "dark" ||
      (prefs.theme === "system" &&
        matchMedia("(prefers-color-scheme: dark)").matches);
    const hc = !!prefs.contrast;
    const fg = hc ? (dark ? "#fff" : "#000") : dark ? "#e8e4d4" : "#1d1d1b";
    const bg = hc ? (dark ? "#000" : "#fff") : dark ? "#17160f" : "#fffbe6";
    const fam =
      {
        serif: 'Georgia, "Iowan Old Style", "Times New Roman", serif',
        sans: 'system-ui, "Segoe UI", sans-serif',
        mono: 'ui-monospace, Consolas, "Courier New", monospace',
      }[prefs.font] || "serif";

    const host = document.createElement("div");
    host.id = ID;
    host.style.cssText =
      "all:initial;position:fixed;inset:0;z-index:2147483647;";
    const root2 = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      .v{position:absolute;inset:0;overflow:auto;background:${bg};color:${fg};
        font:${prefs.size}px/${prefs.spacing / 100} ${fam};outline:none;}
      .c{box-sizing:border-box;max-width:${prefs.width}ch;margin:0 auto;padding:56px 24px 96px;}
      h1,h2,h3,h4{line-height:1.25;margin:1.4em 0 .5em}
      h1{font-size:1.7em;margin-top:0} h2{font-size:1.35em} h3{font-size:1.15em} h4{font-size:1em}
      p,li,blockquote,pre{margin:0 0 .9em}
      li{margin-left:1.2em;list-style:disc}
      blockquote{border-left:3px solid currentColor;padding-left:1em;opacity:.85}
      pre{white-space:pre-wrap;font-family:ui-monospace,Consolas,monospace;font-size:.9em}
      button{position:fixed;top:12px;right:20px;font:600 13px system-ui,sans-serif;color:${fg};
        background:transparent;border:1px solid currentColor;border-radius:8px;padding:6px 12px;cursor:pointer}
      button:focus-visible,.v:focus-visible{outline:2px solid currentColor;outline-offset:2px}
      .e{opacity:.7}`;
    const view = document.createElement("div");
    view.className = "v";
    view.tabIndex = -1;
    view.setAttribute("role", "document");
    view.setAttribute("aria-label", "Reading view");
    const col = document.createElement("div");
    col.className = "c";
    if (title) {
      const h = document.createElement("h1");
      h.textContent = title;
      col.append(h);
    }
    items.forEach(([tag, t]) => {
      if (tag === "h1" && t === title) return;
      const n = document.createElement(tag);
      n.textContent = t;
      col.append(n);
    });
    if (!items.length) {
      const p = document.createElement("p");
      p.className = "e";
      p.textContent = "No readable text found on this page.";
      col.append(p);
    }
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close (Esc)";
    close.setAttribute("aria-label", "Close reading view");
    view.append(col);
    root2.append(style, view, close);

    const prevOverflow = document.documentElement.style.overflow;
    function onKey(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        host.__close();
      }
    }
    host.__close = () => {
      removeEventListener("keydown", onKey, true);
      document.documentElement.style.overflow = prevOverflow;
      host.remove();
    };
    close.onclick = () => host.__close();
    addEventListener("keydown", onKey, true);
    document.documentElement.style.overflow = "hidden";
    document.documentElement.append(host);
    view.focus();
  } catch (e) {}
});
