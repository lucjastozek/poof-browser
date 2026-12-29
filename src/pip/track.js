(() => {
  if (window.__poofUV) return;
  // Videos the user started or is following. Only these are ever popped out.
  const uv = (window.__poofUV = new WeakSet());
  // A press this recent makes a video that starts now user-started. The browser's own transient
  // activation lasts about as long, and players often start the video a moment after the click.
  const GESTURE_MS = 5000;
  // For this long after a press, or after a watched video stopped, an autoplayed content video
  // (the next episode) still counts as something the user is watching.
  const FOLLOW_MS = 180000;
  // Shorter clips are previews, trailers and ads: they pop out only when nothing longer plays.
  const CONTENT_MIN_S = 120;
  // The user started a video in this tab before the browser was reopened (set by the host on the first load of
  // the session). Chromium lets a site that has played media before start it again on its own, so the video that
  // starts now is the one the user was watching: it counts as theirs, as if they had pressed play.
  const seeded = __SEEDED__;
  const SCROLL_KEYS = new Set([
    "ArrowUp",
    "ArrowDown",
    "PageUp",
    "PageDown",
    "Home",
    "End",
  ]);
  const MEDIA_EVENTS = [
    "play",
    "playing",
    "volumechange",
    "pause",
    "ended",
    "emptied",
  ];
  const opts = { capture: true, passive: true };
  const post = (o) => {
    try {
      window.__poofPost(JSON.stringify(o));
    } catch (e) {}
  };
  const isLive = (v) =>
    typeof MediaStream !== "undefined" && v.srcObject instanceof MediaStream;
  const audible = (v) => !v.muted && v.volume > 0;
  const isContent = (v) =>
    v.duration === Infinity || v.duration >= CONTENT_MIN_S;
  // Shared with enter.js, which runs as a separate script.
  window.__poofPip = { isLive, audible, isContent };

  let last = -Infinity; // last trusted press on this page
  let lastStop = -Infinity; // last time a watched video paused or ended
  let told = false;
  const watching = new Set(); // audible content videos playing now (pruned when they stop)
  // A reload ends the page. If a watched video was playing then, the reloaded page counts it as stopped just now,
  // so a video it starts again on its own within FOLLOW_MS is still the one the user was watching.
  const CARRY = "poof-watching";
  try {
    const at = Number(sessionStorage.getItem(CARRY));
    sessionStorage.removeItem(CARRY);
    if (at) lastStop = performance.now() - (Date.now() - at);
  } catch (e) {}

  const stamp = (e) => {
    if (!e.isTrusted) return;
    if (e.type === "keydown" && SCROLL_KEYS.has(e.key)) return;
    last = performance.now();
  };
  for (const t of [
    "pointerdown",
    "mousedown",
    "touchstart",
    "keydown",
    "click",
  ])
    window.addEventListener(t, stamp, opts);

  const pressedRecently = () =>
    performance.now() - last < GESTURE_MS ||
    !!(navigator.userActivation && navigator.userActivation.isActive);
  const engaged = () => {
    if (seeded) return true;
    const now = performance.now();
    return (
      now - last < FOLLOW_MS || watching.size > 0 || now - lastStop < FOLLOW_MS
    );
  };
  const stop = (v) => {
    if (watching.delete(v)) lastStop = performance.now();
  };
  // Drops watched videos that were removed or stopped without an event we saw.
  const prune = () => {
    for (const v of [...watching])
      if (!v.isConnected || v.paused || v.ended) stop(v);
  };
  const follows = (v) => {
    prune();
    return isContent(v) && audible(v) && !isLive(v) && engaged();
  };
  // Only a video still playing when the page goes away is carried over; one the user paused is not.
  window.addEventListener("pagehide", () => {
    prune();
    if (!watching.size) return;
    try {
      sessionStorage.setItem(CARRY, String(Date.now()));
    } catch (e) {}
  });
  const mark = (v) => {
    uv.add(v);
    // Tell the host once, so it only wakes this page for auto-PIP when a video was started.
    if (!told) {
      told = true;
      post({ t: "vid" });
    }
  };
  const onMedia = (e) => {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement)) return;
    if (e.type === "pause" || e.type === "ended" || e.type === "emptied")
      return stop(v);
    if (v.paused || v.ended) return;
    // Calls (Meet, Teams, Zoom) play a live MediaStream the user joined: those always count.
    const start =
      isLive(v) || pressedRecently() || (e.type === "playing" && follows(v));
    if (!uv.has(v) && start) mark(v);
    if (uv.has(v) && audible(v) && isContent(v) && !isLive(v)) watching.add(v);
  };

  const listen = (target) => {
    for (const t of MEDIA_EVENTS) target.addEventListener(t, onMedia, opts);
  };
  listen(document);
  // Media events do not leave a shadow root, so players built as web components need their
  // root listened to directly. Roots created before this script runs do not exist yet.
  try {
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      listen(root);
      return root;
    };
  } catch (e) {}

  // Lets the host keep a page that is showing a PIP window alive and untrimmed.
  document.addEventListener(
    "enterpictureinpicture",
    () => post({ t: "pip", active: true }),
    opts,
  );
  document.addEventListener(
    "leavepictureinpicture",
    () => post({ t: "pip", active: false }),
    opts,
  );
})();
