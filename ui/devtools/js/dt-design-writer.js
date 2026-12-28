/* DevTools panel: writes to an element's style attribute, one at a time. Only the newest write waits
   while one is in flight, so scrubbing a control never floods the page. */
"use strict";

const StyleWriter = (() => {
  let pending = null;
  let busy = false;

  async function pump() {
    if (busy) return;
    busy = true;
    while (pending) {
      const entry = pending;
      pending = null;
      try {
        await cdp.send(entry.job.method, entry.job.params);
        entry.waiters.forEach((done) => done.resolve());
      } catch (error) {
        entry.waiters.forEach((done) => done.reject(error));
      }
    }
    busy = false;
  }

  function send(job) {
    return new Promise((resolve, reject) => {
      if (!pending) pending = { job, waiters: [] };
      pending.job = job;
      pending.waiters.push({ resolve, reject });
      pump();
    });
  }

  /** Writes `text` as the style attribute of `node`; empty text removes the attribute. */
  const inline = (node, text) =>
    send(
      text === ""
        ? {
            method: "DOM.removeAttribute",
            params: { nodeId: node.id, name: "style" },
          }
        : {
            method: "DOM.setAttributeValue",
            params: { nodeId: node.id, name: "style", value: text },
          },
    );

  return { inline };
})();
