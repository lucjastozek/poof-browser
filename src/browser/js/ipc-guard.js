/* Page scripts post to the browser through `__poofPost`, never through `window.ipc` directly.
   WebView2 hands the sending page's own URL to wry, which turns it into an `http::Uri` with
   `unwrap()`: a `data:` or `blob:` document, or a URL with a raw space, makes that panic and
   abort the whole browser. Such a page simply does not post. */
(() => {
  const SAFE_PROTOCOL = /^(https?|about|poof):$/;
  window.__poofPost = (s) => {
    if (!SAFE_PROTOCOL.test(location.protocol) || /\s/.test(location.href))
      return;
    try {
      window.ipc.postMessage(s);
    } catch (e) {}
  };
})();
