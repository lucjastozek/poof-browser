/* ---------- welcome tour ----------
   The native side reports `welcome: true` until the tour has ended (`welcome_done`). The first such
   state opens the tour in the stage, where the start page would be. The sidebar stays visible and
   reacts to each choice, and a spotlight frames the part of it the current step is about.
   Every way out (finish, skip, Escape, another view opening) ends the tour once. A tour cut short
   by a closed window comes back the next time poof starts. */

/* Pixels between a spotlighted element and the ring drawn around it. */
const TOUR_RING_GAP = 5;

/* Every step: the sidebar part it points at (a selector, or none) and how it is drawn. */
const TOUR_STEPS = [
  { name: "Welcome", point: null, draw: drawTourHello },
  { name: "Look & feel", point: "#side", draw: drawTourLook },
  { name: "Search", point: "#url", draw: drawTourSearch },
  { name: "Import", point: null, draw: drawTourImport },
  { name: "Spaces", point: "#foot", draw: drawTourSpaces },
  { name: "Default browser", point: null, draw: drawTourDefault },
  { name: "Ready", point: "#newtab", draw: drawTourDone },
];

let tourStarted = false; // the tour opens once per run: closing it does not bring it back
let tourActive = false; // it is on screen
let tourIndex = 0;
let tourBodyEl = null;
let tourRail = null;
let tourBackBtn = null;
let tourSecondaryBtn = null;
let tourNextBtn = null;
let tourRing = null;
let tourPointSel = null;
let tourObserver = null;

/* Called from the state handler the first time the native side reports the tour is due. */
function startTour() {
  tourStarted = true;
  openView("welcome");
}

/* Builds the tour inside the stage. */
function buildWelcome(v) {
  tourActive = true;
  tourMadeSpace = null;
  const root = el("div", "tour");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Welcome to poof");
  root.addEventListener("keydown", tourKeys);
  tourBodyEl = el("div", "tour-body");
  root.append(tourHeader(), tourBodyEl, tourFooter());
  v.replaceChildren(root);
  tourObserver = new ResizeObserver(() => tourPlace());
  tourObserver.observe($("side"));
  tourShow(0, 1);
}

/* The step dots and the skip button. Each dot jumps to its step. */
function tourHeader() {
  const head = el("header", "tour-head");
  tourRail = el("div", "tour-rail");
  tourRail.setAttribute("role", "group");
  tourRail.setAttribute("aria-label", "Tour steps");
  TOUR_STEPS.forEach((step, i) => {
    const dot = el("button");
    dot.type = "button";
    dot.title = `Step ${i + 1} of ${TOUR_STEPS.length}: ${step.name}`;
    dot.onclick = () => tourShow(i, i < tourIndex ? -1 : 1);
    tourRail.append(dot);
  });
  const skip = el("button", "tour-skip", "Skip tour");
  skip.type = "button";
  skip.onclick = () => tourEnd();
  head.append(tourRail, skip);
  return head;
}

/* Back, an optional secondary action, and the forward button. Each step sets the last two with
   tourSetNext and tourSetSecondary. */
function tourFooter() {
  const foot = el("footer", "tour-foot");
  tourBackBtn = btn("ghost tour-back", "Back", () => tourGo(-1));
  tourSecondaryBtn = btn("ghost tour-secondary", "", null);
  tourNextBtn = btn("primary tour-next", "Next", () => tourGo(1));
  foot.append(tourBackBtn, el("span", "grow"), tourSecondaryBtn, tourNextBtn);
  return foot;
}

/* Sets the forward button for the step on screen. */
function tourSetNext(label, onClick) {
  tourNextBtn.textContent = label;
  tourNextBtn.onclick = onClick;
  tourNextBtn.disabled = false;
}

/* A second action beside the forward one (such as "Skip for now"); no label hides it. */
function tourSetSecondary(label, onClick) {
  tourSecondaryBtn.hidden = !label;
  tourSecondaryBtn.textContent = label || "";
  tourSecondaryBtn.onclick = onClick || null;
}

/* Draws step `i`. `dir` (1 or -1) decides which way the step slides in. */
function tourShow(i, dir) {
  if (!tourActive) return;
  tourIndex = i;
  // A colour a step previews lasts only while that step is open.
  tourPreviewColor = null;
  applyColor(curSpace().color);
  const page = el("section", "tour-step" + (dir < 0 ? " back" : ""));
  tourBodyEl.replaceChildren(page);
  tourBodyEl.scrollTop = 0;
  tourBackBtn.hidden = i === 0;
  tourSetNext("Next", () => tourGo(1));
  tourSetSecondary(null);
  tourPaintRail();
  TOUR_STEPS[i].draw(page);
  tourPoint(TOUR_STEPS[i].point);
  const heading = page.querySelector("h2");
  if (heading) heading.focus({ preventScroll: true });
}

function tourPaintRail() {
  [...tourRail.children].forEach((dot, i) => {
    dot.classList.toggle("on", i === tourIndex);
    dot.classList.toggle("done", i < tourIndex);
    if (i === tourIndex) dot.setAttribute("aria-current", "step");
    else dot.removeAttribute("aria-current");
  });
}

/* The tour is over: the command palette is what a fresh start shows (it was the start page). */
function tourEnd() {
  openView("palette");
}

/* Moves by `delta` steps. Past the last step the tour is finished. */
function tourGo(delta) {
  const next = tourIndex + delta;
  if (next < 0) return;
  if (next >= TOUR_STEPS.length) tourEnd();
  else tourShow(next, delta);
}

/* Left and right arrows step through the tour, unless a text field has the keyboard. */
function tourKeys(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  if (isTyping(e.target)) return;
  if (e.key === "ArrowRight") {
    e.preventDefault();
    tourGo(1);
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    tourGo(-1);
  }
}

/* Frames the sidebar part `selector` names. No selector removes the ring. */
function tourPoint(selector) {
  tourPointSel = selector;
  if (!selector) {
    if (tourRing) tourRing.remove();
    tourRing = null;
    return;
  }
  if (!tourRing) {
    tourRing = el("div", "tour-ring");
    tourRing.setAttribute("aria-hidden", "true");
    document.body.append(tourRing);
  }
  tourPlace();
}

/* Moves the ring onto its target. It is hidden while the target is collapsed or off screen. */
function tourPlace() {
  if (!tourRing || !tourPointSel) return;
  const target = document.querySelector(tourPointSel);
  const r = target && target.getBoundingClientRect();
  const shown =
    !!r &&
    r.width > 0 &&
    r.height > 0 &&
    r.right > 0 &&
    r.bottom > 0 &&
    r.left < innerWidth &&
    r.top < innerHeight;
  tourRing.hidden = !shown;
  if (!shown) return;
  const g = TOUR_RING_GAP;
  Object.assign(tourRing.style, {
    left: r.left - g + "px",
    top: r.top - g + "px",
    width: r.width + 2 * g + "px",
    height: r.height + 2 * g + "px",
  });
}

window.__tourSync = () => tourPlace();

/* Runs whenever a view closes. Ends the tour once and tells the native side it is done. */
window.__leaveTour = () => {
  if (!tourActive) return;
  tourActive = false;
  tourObserver.disconnect();
  tourObserver = null;
  tourPoint(null);
  send({ cmd: "welcome_done" });
};
