/* Picture-in-picture inside the browser. The card shows only the video of this page, with its own
   controls laid out like the browser's native picture-in-picture window: the favicon and title, back
   and close, a large play button with ten-second skips, a seek bar with a knob, the time and mute.
   The page is changed only while the card is on screen: everything beside the video's path through the
   page is hidden, and exit.js puts it all back. The video is never moved, so it keeps playing. Moves
   and resizes are sent to the browser, which places the card. */
(() => {
  if (window.__poofPipOff) window.__poofPipOff();
  // What happened, for the browser's log: the card's setup, or the error that stopped it.
  const report = (kind, data) => {
    try {
      window.ipc.postMessage(JSON.stringify(Object.assign({ t: kind }, data)));
    } catch (e) {}
  };
  // Every change to the page is recorded here, so a failure can put it all back.
  const saved = [];
  const restoreAll = () => {
    for (let i = saved.length - 1; i >= 0; i--) {
      const [el, css] = saved[i];
      if (css !== null) {
        el.setAttribute("style", css);
        continue;
      }
      el.removeAttribute("style");
      // Chromium can leave an empty style attribute behind after the CSS object was used.
      if (el.getAttribute("style") === "") el.removeAttribute("style");
    }
    saved.length = 0;
  };
  try {
    const pip = window.__poofPip;
    if (!pip) {
      report("pip_none", {
        reason: "the tracking script is not in this page",
        videos: 0,
      });
      return;
    }
    const { isLive, isContent } = pip;

    // Players built as web components keep their <video> inside an open shadow root.
    const videosIn = (root, out = []) => {
      out.push(...root.querySelectorAll("video"));
      for (const el of root.querySelectorAll("*"))
        if (el.shadowRoot) videosIn(el.shadowRoot, out);
      return out;
    };
    const parentOf = (n) =>
      n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentNode;
    const onScreen = (v) => {
      const r = v.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      return w > 0 && h > 0 ? w * h : 0;
    };
    // Any video with a picture can be shown. Playing ones come first, then content over previews,
    // then the video on screen, then the biggest. The browser only asks for a card when something is
    // playing, so a paused video here means the user asked for picture-in-picture on it.
    const shown = (v) =>
      getComputedStyle(v).display !== "none" &&
      v.offsetWidth > 0 &&
      v.offsetHeight > 0;
    const candidates = videosIn(document).filter(
      (v) =>
        !v.ended &&
        v.readyState > 1 &&
        shown(v) &&
        (isLive(v) ? v.videoWidth > 0 : v.videoWidth >= 240),
    );
    // A video the viewer can see comes first; among those, one that is playing, then content over
    // previews, then the biggest. Only when none is on the page is a playing video taken.
    const rank = (v) => [
      onScreen(v) > 0 ? 1 : 0,
      !v.paused ? 1 : 0,
      isContent(v) || isLive(v) ? 1 : 0,
      onScreen(v),
      v.videoWidth * v.videoHeight,
    ];
    candidates.sort((a, b) => {
      const [ra, rb] = [rank(a), rank(b)];
      for (let i = 0; i < ra.length; i++)
        if (ra[i] !== rb[i]) return rb[i] - ra[i];
      return 0;
    });
    const video = candidates[0];
    if (!video) {
      report("pip_none", {
        reason: "no video with a picture is on the page",
        videos: videosIn(document).length,
      });
      return;
    }

    // ---- isolating the video --------------------------------------------------------------
    // Style changes are recorded with the style attribute they replace, so exit can restore it exactly.
    const restyle = (el, css) => {
      saved.push([el, el.getAttribute("style")]);
      for (const [prop, value] of css)
        el.style.setProperty(prop, value, "important");
    };
    // The path from the video up to <body> must not clip, transform or stack the fixed video.
    const PATH_RESET = [
      ["transform", "none"],
      ["filter", "none"],
      ["backdrop-filter", "none"],
      ["perspective", "none"],
      ["contain", "none"],
      ["overflow", "visible"],
      ["clip-path", "none"],
      ["mask", "none"],
      ["opacity", "1"],
      ["isolation", "auto"],
      ["will-change", "auto"],
    ];
    const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "TEMPLATE"]);
    for (
      let n = video;
      n && n !== document.body && n !== document.documentElement;
      n = parentOf(n)
    ) {
      if (n !== video) restyle(n, PATH_RESET);
      const siblings = n.parentNode ? n.parentNode.children : [];
      for (const c of siblings)
        if (c !== n && !SKIP.has(c.tagName)) restyle(c, [["display", "none"]]);
    }
    const BLACK = [
      ["background", "#000"],
      ["overflow", "hidden"],
    ];
    restyle(document.documentElement, BLACK);
    if (document.body) restyle(document.body, [...BLACK, ...PATH_RESET]);
    restyle(video, [
      ...PATH_RESET,
      ["position", "fixed"],
      ["inset", "0"],
      ["width", "100%"],
      ["height", "100%"],
      ["max-width", "none"],
      ["max-height", "none"],
      ["margin", "0"],
      ["object-fit", "contain"],
      ["z-index", "2147483646"],
      ["background", "#000"],
    ]);

    // ---- the card's controls -------------------------------------------------------------
    const NS = "http://www.w3.org/2000/svg";
    // The browser's own font stack (theme.css) and the accent of the current space.
    const FONT =
      "Inter,'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif";
    const ACCENT =
      (window.__poofPipLook && window.__poofPipLook.accent) || "#3d82f5";
    // The card's icons are MingCute's, built one element at a time (no markup is parsed from a string,
    // which sites that enforce Trusted Types refuse).
    const glyph = (name, size) => {
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
      svg.setAttribute("aria-hidden", "true");
      svg.style.cssText = "display:block;pointer-events:none;overflow:visible";
      for (const [tag, attrs] of (window.__poofCardIcons || {})[name] || []) {
        const el = document.createElementNS(NS, tag);
        for (const key of Object.keys(attrs)) el.setAttribute(key, attrs[key]);
        svg.append(el);
      }
      return svg;
    };
    const BTN =
      "all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:30px;padding:0 4px;border-radius:50%;color:#fff;cursor:pointer;";
    const button = (name, label, onClick, size = 18, extra = "") => {
      const b = document.createElement("button");
      b.addEventListener(
        "pointerenter",
        () => (b.style.background = "rgba(255,255,255,.14)"),
      );
      b.addEventListener("pointerleave", () => (b.style.background = ""));
      b.type = "button";
      b.setAttribute("data-control", name);
      b.setAttribute("aria-label", label);
      b.title = label;
      b.style.cssText = BTN + extra;
      b.append(glyph(name, size));
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
      });
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      return b;
    };
    const send = (msg) => {
      try {
        window.ipc.postMessage(JSON.stringify(msg));
      } catch (e) {}
    };
    const clock = (s) => {
      if (!isFinite(s) || s < 0) s = 0;
      const t = Math.floor(s);
      const h = Math.floor(t / 3600);
      const m = Math.floor((t % 3600) / 60);
      const sec = String(t % 60).padStart(2, "0");
      return h
        ? h + ":" + String(m).padStart(2, "0") + ":" + sec
        : m + ":" + sec;
    };

    const ui = document.createElement("div");
    ui.id = "__poofPip";
    ui.setAttribute("role", "region");
    ui.setAttribute("aria-label", "Picture in picture");
    ui.style.cssText = `position:fixed;inset:0;z-index:2147483647;color:#fff;user-select:none;-webkit-user-select:none;touch-action:none;cursor:default;font:500 12px/1.2 ${FONT};`;

    // The shades behind the bars keep the controls readable over any picture.
    const shadeTop = document.createElement("div");
    shadeTop.style.cssText =
      "position:absolute;left:0;right:0;top:0;height:64px;pointer-events:none;background:linear-gradient(rgba(0,0,0,.62),rgba(0,0,0,0));transition:opacity .18s";
    const shadeBottom = document.createElement("div");
    shadeBottom.style.cssText =
      "position:absolute;left:0;right:0;bottom:0;height:96px;pointer-events:none;background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.8));transition:opacity .18s";

    // Top: the site's icon and the title, and back and close.
    const topBar = document.createElement("div");
    topBar.style.cssText =
      "position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:8px;padding:9px 8px 0 12px;transition:opacity .18s";
    const favicon = document.createElement("img");
    const iconLink = document.querySelector('link[rel~="icon"][href]');
    favicon.alt = "";
    favicon.style.cssText =
      "width:16px;height:16px;flex:none;border-radius:3px;object-fit:contain";
    favicon.onerror = () => favicon.remove();
    // The page's own icon, or the site's icon file; with neither, the image is taken away.
    try {
      favicon.src = iconLink
        ? iconLink.href
        : new URL("/favicon.ico", location.href).href;
    } catch (e) {
      favicon.remove();
    }
    const title = document.createElement("div");
    title.style.cssText =
      "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 13px/1.2 " +
      FONT +
      ";text-shadow:0 1px 2px rgba(0,0,0,.5)";
    title.textContent = document.title || location.hostname;
    const backBtn = button(
      "back",
      "Go back to this tab",
      () => send({ t: "pip_open" }),
      18,
      "min-width:28px;height:28px",
    );
    const closeBtn = button(
      "close",
      "Close picture in picture",
      () => send({ t: "pip_close" }),
      18,
      "min-width:28px;height:28px",
    );
    topBar.append(favicon, title, backBtn, closeBtn);

    // Centre: a large play button, with ten-second skips either side.
    const centre = document.createElement("div");
    centre.style.cssText =
      "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;gap:22px;transition:opacity .18s";
    const playBtn = button(
      "play",
      "Play",
      () => togglePlay(),
      26,
      "width:58px;height:58px;min-width:0;border-radius:50%;background:rgba(18,18,18,.5);border:1px solid rgba(255,255,255,.16)",
    );
    const backSkip = button("back10", "Back 10 seconds", () => seekBy(-10), 28);
    const fwdSkip = button("fwd10", "Forward 10 seconds", () => seekBy(10), 28);
    centre.append(backSkip, playBtn, fwdSkip);

    // Bottom: the seek bar with its knob, then the time and mute.
    const bottom = document.createElement("div");
    bottom.style.cssText =
      "position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;gap:4px;padding:0 12px 9px;transition:opacity .18s";
    const progress = document.createElement("div");
    progress.setAttribute("role", "slider");
    progress.setAttribute("aria-label", "Seek");
    progress.setAttribute("aria-valuemin", "0");
    progress.style.cssText =
      "position:relative;height:16px;cursor:pointer;touch-action:none;display:flex;align-items:center";
    const track = document.createElement("div");
    track.style.cssText =
      "position:relative;width:100%;height:3px;border-radius:3px;background:rgba(255,255,255,.3)";
    const fill = document.createElement("div");
    fill.style.cssText = `position:absolute;left:0;top:0;bottom:0;width:0;border-radius:3px;background:${ACCENT}`;
    const knob = document.createElement("div");
    knob.style.cssText =
      "position:absolute;top:50%;left:0;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.25),0 1px 3px rgba(0,0,0,.45)";
    track.append(fill, knob);
    progress.append(track);
    const row = document.createElement("div");
    row.style.cssText = "display:flex;align-items:center;gap:4px;min-width:0";
    const timeEl = document.createElement("span");
    timeEl.style.cssText =
      "min-width:0;overflow:hidden;white-space:nowrap;font-variant-numeric:tabular-nums;font-size:12px;text-shadow:0 1px 2px rgba(0,0,0,.5);padding-left:2px";
    const spacer = document.createElement("span");
    spacer.style.cssText = "flex:1";
    const muteBtn = button(
      "volume",
      "Mute",
      () => (video.muted = !video.muted),
      18,
    );
    row.append(timeEl, spacer, muteBtn);
    bottom.append(progress, row);

    // The corner grip resizes the card, keeping the picture's shape.
    const grip = document.createElement("div");
    grip.setAttribute("data-grip", "");
    grip.style.cssText =
      "position:absolute;right:0;bottom:0;width:24px;height:24px;cursor:nwse-resize;color:rgba(255,255,255,.7);display:flex;align-items:flex-end;justify-content:flex-end;padding:0 4px 4px 0";
    grip.append(glyph("grip", 14));

    ui.append(shadeTop, shadeBottom, topBar, centre, bottom, grip);
    (document.body || document.documentElement).appendChild(ui);

    // ---- playback ------------------------------------------------------------------------
    const live = () => isLive(video) || video.duration === Infinity;
    const togglePlay = () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    };
    const seekTo = (s) => {
      if (live() || !isFinite(video.duration)) return;
      video.currentTime = Math.min(Math.max(s, 0), video.duration);
    };
    const seekBy = (d) => seekTo(video.currentTime + d);

    const paint = () => {
      const paused = video.paused || video.ended;
      playBtn.replaceChildren(glyph(paused ? "play" : "pause", 26));
      playBtn.setAttribute("aria-label", paused ? "Play" : "Pause");
      playBtn.title = paused ? "Play" : "Pause";
      muteBtn.replaceChildren(
        glyph(video.muted || video.volume === 0 ? "mute" : "volume", 18),
      );
      muteBtn.setAttribute("aria-label", video.muted ? "Unmute" : "Mute");
      const isLiveNow = live();
      progress.style.display = isLiveNow ? "none" : "flex";
      backSkip.style.display = isLiveNow ? "none" : "";
      fwdSkip.style.display = isLiveNow ? "none" : "";
      if (isLiveNow) {
        timeEl.textContent = "LIVE";
      } else {
        const d = video.duration;
        const ratio = isFinite(d) && d > 0 ? video.currentTime / d : 0;
        const pct = Math.min(100, ratio * 100) + "%";
        fill.style.width = pct;
        knob.style.left = pct;
        progress.setAttribute(
          "aria-valuemax",
          String(Math.round(isFinite(d) ? d : 0)),
        );
        progress.setAttribute(
          "aria-valuenow",
          String(Math.round(video.currentTime)),
        );
        timeEl.textContent = clock(video.currentTime) + " / " + clock(d);
      }
      compact();
    };

    // A narrow or short card keeps what matters: play, the time, back and close.
    const compact = () => {
      const narrow = innerWidth < 300;
      const hideTime = innerWidth < 230;
      const skips = narrow || live() ? "none" : "";
      backSkip.style.display = skips;
      fwdSkip.style.display = skips;
      muteBtn.style.display = narrow ? "none" : "";
      timeEl.style.display = hideTime ? "none" : "";
      title.style.display = innerHeight < 150 ? "none" : "";
      favicon.style.display = innerHeight < 150 ? "none" : "";
    };

    // Seeking by dragging the bar.
    let scrubbing = false;
    const seekFromPointer = (e) => {
      const r = progress.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      if (isFinite(video.duration)) seekTo(ratio * video.duration);
    };
    progress.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      scrubbing = true;
      try {
        progress.setPointerCapture(e.pointerId);
      } catch (err) {}
      seekFromPointer(e);
    });
    progress.addEventListener("pointermove", (e) => {
      if (scrubbing) seekFromPointer(e);
    });
    const endScrub = () => (scrubbing = false);
    progress.addEventListener("pointerup", endScrub);
    progress.addEventListener("pointercancel", endScrub);

    // ---- moving and resizing the card ------------------------------------------------------
    // In its own window the browser moves and resizes the card natively, which keeps the motion with the
    // pointer. The page only asks for it: once the pointer has moved a little, a drag starts; the
    // corner grip starts a resize.
    let press = null; // a press on the picture: a click plays or pauses, a drag moves the card
    const DRAG_PX = 4;
    ui.addEventListener("pointerdown", (e) => {
      if (
        e.button !== 0 ||
        e.target.closest("[data-control]") ||
        e.target.closest("[data-grip]")
      )
        return;
      if (progress.contains(e.target)) return;
      press = { x: e.screenX, y: e.screenY, moved: false };
      try {
        ui.setPointerCapture(e.pointerId);
      } catch (err) {}
      wake();
    });
    ui.addEventListener("pointermove", (e) => {
      wake();
      if (!press || press.moved) return;
      if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < DRAG_PX)
        return;
      press.moved = true;
      send({ t: "pip_drag" });
    });
    const endPress = (e) => {
      if (press && !press.moved && e.type === "pointerup") togglePlay();
      press = null;
      try {
        if (ui.hasPointerCapture(e.pointerId))
          ui.releasePointerCapture(e.pointerId);
      } catch (err) {}
    };
    ui.addEventListener("pointerup", endPress);
    ui.addEventListener("pointercancel", endPress);

    grip.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      send({ t: "pip_resize", edge: "southeast" });
    });

    // ---- showing and hiding the bars --------------------------------------------------------
    // The bars show while the pointer moves over the card, stay while paused, and fade after a moment
    // of stillness while playing. The timer runs only after a move, and stops with it.
    let idle = 0;
    const showBars = (on) => {
      const v = on ? "1" : "0";
      topBar.style.opacity = bottom.style.opacity = centre.style.opacity = v;
      topBar.style.pointerEvents =
        bottom.style.pointerEvents =
        centre.style.pointerEvents =
          on ? "auto" : "none";
      shadeTop.style.opacity = shadeBottom.style.opacity = v;
    };
    const wake = () => {
      showBars(true);
      clearTimeout(idle);
      if (!video.paused && !scrubbing)
        idle = setTimeout(() => showBars(false), 1200);
    };
    showBars(true);

    // ---- keys -----------------------------------------------------------------------------
    const onKey = (e) => {
      if (
        e.target &&
        e.target.closest &&
        e.target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      const map = {
        " ": () => togglePlay(),
        k: () => togglePlay(),
        ArrowLeft: () => seekBy(-5),
        ArrowRight: () => seekBy(5),
        j: () => seekBy(-10),
        l: () => seekBy(10),
        m: () => (video.muted = !video.muted),
      };
      const act = map[e.key];
      if (!act) return;
      e.preventDefault();
      wake();
      act();
    };
    document.addEventListener("keydown", onKey, true);

    // ---- the video reports what it is doing; the card follows, with no timer of its own -----
    const EVENTS = [
      "play",
      "pause",
      "ended",
      "timeupdate",
      "durationchange",
      "seeking",
      "seeked",
      "volumechange",
      "emptied",
    ];
    for (const name of EVENTS) video.addEventListener(name, paint);
    window.addEventListener("resize", compact);
    paint();
    wake();

    report("pip_info", {
      width: innerWidth,
      height: innerHeight,
      hidden: saved.length,
      video: video.videoWidth + "x" + video.videoHeight,
      paused: video.paused,
      visibility: document.visibilityState,
      display: getComputedStyle(video).display,
      rect:
        video.getBoundingClientRect().width +
        "x" +
        video.getBoundingClientRect().height,
    });
    // Once the card is up: do new frames reach the video? A playing video that presents none is a
    // black card, and the browser shows the card again.
    const quality = () =>
      video.getVideoPlaybackQuality ? video.getVideoPlaybackQuality() : null;
    const framesAtStart = quality() ? quality().totalVideoFrames : 0;
    const checkTimer = setTimeout(() => {
      const q = quality();
      report("pip_check", {
        presented: q ? q.totalVideoFrames - framesAtStart : 0,
        dropped: q ? q.droppedVideoFrames : 0,
        playing: !video.paused && !video.ended,
        visibility: document.visibilityState,
        ready: video.readyState,
        width: innerWidth,
        height: innerHeight,
      });
    }, 1500);

    window.__poofPipOff = () => {
      restoreAll();
      clearTimeout(idle);
      clearTimeout(checkTimer);
      for (const name of EVENTS) video.removeEventListener(name, paint);
      window.removeEventListener("resize", compact);
      document.removeEventListener("keydown", onKey, true);
      ui.remove();
      delete window.__poofPipOff;
    };
  } catch (error) {
    report("pip_error", { message: String((error && error.stack) || error) });
    restoreAll();
    const leftover = document.getElementById("__poofPip");
    if (leftover) leftover.remove();
  }
})();
