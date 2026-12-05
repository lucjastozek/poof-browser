/* ---------- the empty stage ----------
   What the page area shows when no page is open: the wordmark and one way in to the command palette. */

/* No page is open. The first time in a run that is the command palette, as the start page used to be;
   after that it is the blank stage, and the palette opens when asked (Ctrl+T, the New tab row). */
let emptyStageShown = false;
function showEmptyStage() {
  if (emptyStageShown) {
    openView("blank");
    return;
  }
  emptyStageShown = true;
  openView("palette");
}

/* The chord the user has for a browser action (the default unless they changed it), or "". */
function chordFor(id) {
  const item = (S.shortcuts || []).find((x) => x.id === id);
  return item ? item.chord : "";
}

function buildBlank(v) {
  const wrap = el("div", "blank");
  const mark = el("div", "mark", "poof");
  mark.append(el("i"));
  const hint = el("p", "blank-hint", "Nothing is open.");
  const go = el("button", "blank-go");
  go.type = "button";
  go.append(ic("search", 16), el("span", null, "Search or enter an address"));
  const chord = chordFor("new_tab");
  if (chord) go.append(chordNode(chord));
  go.onclick = () => window.__openNewTab();
  wrap.append(mark, hint, go);
  v.replaceChildren(wrap);
}
