(async () => {
  if (document.pictureInPictureElement) return;
  const uv = window.__poofUV;
  const pip = window.__poofPip;
  if (!uv || !pip) return;
  const { isLive, audible, isContent } = pip;
  // Ad containers name themselves with an "ad" or "ads" word: "ad-showing", "video-ads".
  const AD_WORD = /(^|[-_\s])ads?([-_\s]|$)/i;
  const parentOf = (n) =>
    n.parentElement || (n.parentNode && n.parentNode.host) || null;
  const inAd = (v) => {
    for (let n = v; n && n !== document.body; n = parentOf(n)) {
      if ([...(n.classList || [])].some((c) => AD_WORD.test(c))) return true;
      if (AD_WORD.test(n.id || "")) return true;
    }
    return false;
  };
  // Players built as web components keep their <video> inside an open shadow root.
  const videosIn = (root, out = []) => {
    out.push(...root.querySelectorAll("video"));
    for (const el of root.querySelectorAll("*"))
      if (el.shadowRoot) videosIn(el.shadowRoot, out);
    return out;
  };
  const onScreen = (v) => {
    const r = v.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const candidates = videosIn(document).filter(
    (v) =>
      uv.has(v) &&
      !v.paused &&
      !v.ended &&
      v.readyState > 1 &&
      (isLive(v) ? v.videoWidth > 0 : v.videoWidth >= 240) &&
      (audible(v) || isLive(v)) &&
      !inAd(v),
  );
  // Content before previews, then the video on screen, then the biggest one.
  const rank = (v) => [
    isContent(v) || isLive(v) ? 1 : 0,
    onScreen(v),
    v.videoWidth * v.videoHeight,
  ];
  candidates.sort((a, b) => {
    const [ra, rb] = [rank(a), rank(b)];
    return rb[0] - ra[0] || rb[1] - ra[1] || rb[2] - ra[2];
  });
  // Meet turns PiP off on its tiles; the user still wants the call popped out.
  for (const v of candidates) {
    if (v.disablePictureInPicture) v.disablePictureInPicture = false;
    try {
      await v.requestPictureInPicture();
      return;
    } catch (e) {}
  }
})();
