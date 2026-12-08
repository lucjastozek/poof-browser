/* An extension popup reports the size of its content, so the browser can fit the bubble to it (Chrome sizes a
   popup to its content). The width is measured as if the page were as wide as its content needs, so a popup
   that fills the bubble's width still reports its real width. Only the popup page runs this. */
(() => {
  // The page does not exist yet when this runs: the root element is read when it is needed.
  let last = "";
  let measuring = false;
  const measure = () => {
    if (measuring || !document.body) return;
    measuring = true;
    const root = document.documentElement;
    const width = root.style.width;
    root.style.width = "max-content";
    let right = 0;
    let bottom = 0;
    document.body.querySelectorAll("*").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        if (r.right > right) right = r.right;
        if (r.bottom > bottom) bottom = r.bottom;
      }
    });
    root.style.width = width;
    measuring = false;
    const w = Math.ceil(right);
    const h = Math.ceil(bottom);
    const key = w + "x" + h;
    if (w > 0 && h > 0 && key !== last) {
      last = key;
      try {
        window.ipc.postMessage(JSON.stringify({ t: "popup_size", w, h }));
      } catch (e) {}
    }
  };
  const start = () => {
    measure();
    // The body only: the width set on the root above must not start another measurement.
    new MutationObserver(measure).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    window.addEventListener("load", measure);
  };
  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
