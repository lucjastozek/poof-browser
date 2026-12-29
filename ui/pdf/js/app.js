/* App shell: views, toolbar, opening files, drag and drop, keyboard. */
"use strict";

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
let view = "home";

function showView(name) {
  view = name;
  for (const id of ["home", "viewer", "tool"]) $(id).hidden = id !== name;
  document.title =
    name === "viewer" && V.doc
      ? V.doc.name
      : name === "tool"
        ? "PDF tools"
        : "PDF viewer & tools";
  renderBar();
  if (name === "viewer") {
    relayout(true);
    rerenderAll();
    scrollBox().focus({ preventScroll: true });
  }
}

async function openInViewer(bytes, name, opts = {}) {
  if (!(await settleEdits())) return;
  const ok = await withBusy("Opening " + name, async () => {
    await openDocument(bytes, name, opts.source);
    return true;
  });
  if (!ok) return;
  showView("viewer");
  if (opts.edit) setAnnotating(true);
}
async function openFile(file, opts) {
  const bytes = await withBusy("Reading " + file.name, () => readBytes(file));
  if (bytes) openInViewer(bytes, file.name, opts);
}
async function openFromDisk() {
  const files = await pickFiles("application/pdf,.pdf", true);
  routeDroppedFiles(files);
}
async function openFromAddress(address) {
  const name =
    decodeURIComponent(
      address.split(/[?#]/)[0].split("/").pop() || "document.pdf",
    ).replace(/^\s+|\s+$/g, "") || "document.pdf";
  const bytes = await withBusy("Opening " + name, async () => {
    const res = await fetch("/fetch?u=" + encodeURIComponent(address), {
      headers: { "x-poof-pdf": "1" },
    });
    if (!res.ok)
      throw new UserError(
        "Couldn’t open this PDF: " + (await res.text()).slice(0, 140),
      );
    return new Uint8Array(await res.arrayBuffer());
  });
  if (!bytes) return showView("home");
  await openInViewer(bytes, name, { source: address });
}

/* ---------- hand-off: pages extracted in one tab open in another ----------
   Tabs of a profile share this origin's IndexedDB, so the bytes wait there under a random key for
   the new tab to pick up (and delete). Old leftovers are swept on every start. */
const HANDOFF_DB = "poofpdf-handoff";
function handoffDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(HANDOFF_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("files");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const idbDone = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
async function handoffPut(bytes, name) {
  const db = await handoffDb();
  const key = crypto.randomUUID();
  const tx = db.transaction("files", "readwrite");
  tx.objectStore("files").put({ bytes, name, t: Date.now() }, key);
  await idbDone(tx);
  db.close();
  return key;
}
async function handoffTake(key) {
  const db = await handoffDb();
  const tx = db.transaction("files", "readwrite");
  const store = tx.objectStore("files");
  const got = await new Promise((resolve) => {
    const r = store.get(key);
    r.onsuccess = () => resolve(r.result || null);
    r.onerror = () => resolve(null);
  });
  store.delete(key);
  // Sweep anything older than half an hour that nobody collected.
  store.openCursor().onsuccess = (e) => {
    const c = e.target.result;
    if (!c) return;
    if (Date.now() - (c.value.t || 0) > 30 * 60 * 1000) c.delete();
    c.continue();
  };
  await idbDone(tx).catch(() => {});
  db.close();
  return got;
}
async function openHandoff(key) {
  history.replaceState(null, "", "/"); // a reload must not look for a file that is gone
  const got = await handoffTake(key).catch(() => null);
  if (!got) {
    toast("That file is no longer available.", 5000);
    return showView("home");
  }
  openInViewer(got.bytes, got.name);
}
/* Opens bytes in a new browser tab. */
async function openInNewTab(bytes, name) {
  const key = await handoffPut(bytes, name);
  const url = "/?h=" + key;
  if (!window.open(url, "_blank"))
    toast("The pages are ready.", 12000, {
      label: "Open in new tab",
      run: () => window.open(url, "_blank"),
    });
}

/* One PDF opens in the viewer; several go to Merge; only images go to Images to PDF. */
function routeDroppedFiles(files) {
  if (!files.length) return;
  if (view === "tool" && activeBench) return activeBench.addFiles(files);
  const pdfs = files.filter(isPdfFile);
  const images = files.filter(isImageFile);
  if (pdfs.length === 1) openFile(pdfs[0]);
  else if (pdfs.length > 1)
    openTool(
      PDF_TOOLS.find((t) => t.id === "merge"),
      pdfs,
    );
  else if (images.length)
    openTool(
      PDF_TOOLS.find((t) => t.id === "img2pdf"),
      images,
    );
  else toast("Drop PDF or image files.");
}

/* Pending edits are never lost silently. Returns whether to go on. */
async function settleEdits() {
  if (!V.doc || (!Ann.items.length && !Forms.dirty)) return true;
  const body = el(
    "p",
    "",
    "You have edits that are not saved into the file yet.",
  );
  const choice = await dialog("Save your edits?", body, [
    { label: "Cancel" },
    { label: "Discard edits" },
    { label: "Save and continue", primary: true },
  ]);
  if (choice === 2) {
    await saveEdited();
    return !Ann.items.length && !Forms.dirty;
  }
  if (choice === 1) {
    Ann.items = [];
    drawAll();
    resetForms();
    return true;
  }
  return false;
}
async function finishEditing() {
  if (Ann.items.length && !(await settleEdits())) return;
  setAnnotating(false);
}
const currentFile = () => ({
  name: V.doc.name.replace(/\.pdf$/i, "") + ".pdf",
  type: "application/pdf",
  bytes: V.doc.bytes,
  password: V.doc.password,
});

async function useToolOnDocument(tool) {
  if (!(await settleEdits())) return;
  startTool(tool, [currentFile()]);
}
async function downloadDocument() {
  if (!V.doc) return;
  if (Ann.items.length || Forms.dirty) return saveEdited();
  saveBytes(V.doc.bytes, V.doc.name.replace(/\.pdf$/i, "") + ".pdf");
}

let dragDepth = 0;
function initDrop() {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    $("drop").hidden = false;
  });
  addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    if (--dragDepth <= 0) (($("drop").hidden = true), (dragDepth = 0));
  });
  addEventListener("dragover", (e) => hasFiles(e) && e.preventDefault());
  addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    $("drop").hidden = true;
    routeDroppedFiles([...e.dataTransfer.files]);
  });
}

/* Keys that show the next or previous page in full screen (see presentStep). */
const PRESENT_NEXT = new Set(["ArrowRight", "ArrowDown", "PageDown", " "]);
const PRESENT_PREV = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]);
function initKeys() {
  addEventListener("keydown", (e) => {
    if (document.querySelector(".scrim")) return;
    if (onAnnotationKey(e)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (mod && key === "o") (e.preventDefault(), openFromDisk());
    else if (view !== "viewer") return;
    else if (mod && key === "f") (e.preventDefault(), openFind());
    else if (mod && key === "s") (e.preventDefault(), downloadDocument());
    else if (mod && key === "p") (e.preventDefault(), printDocument());
    else if (mod && (key === "=" || key === "+"))
      (e.preventDefault(), zoomBy(1.2));
    else if (mod && key === "-") (e.preventDefault(), zoomBy(1 / 1.2));
    else if (mod && key === "0") (e.preventDefault(), setZoom("width"));
    else if ((key === "f3" || (mod && key === "g")) && Find.q)
      (e.preventDefault(), stepFind(e.shiftKey ? -1 : 1));
    else if (!typing && !mod && key === "f")
      (e.preventDefault(), toggleFullscreen());
    else if (!typing && document.fullscreenElement && PRESENT_NEXT.has(e.key))
      (e.preventDefault(), presentStep(1));
    else if (!typing && document.fullscreenElement && PRESENT_PREV.has(e.key))
      (e.preventDefault(), presentStep(-1));
    else if (!typing && key === "home") (e.preventDefault(), goToPage(1));
    else if (!typing && key === "end") (e.preventDefault(), goToPage(V.doc.n));
    else if (!typing && !mod && key === "n") goToPage(V.current + 1);
    else if (!typing && !mod && key === "p") goToPage(V.current - 1);
  });
}

function boot() {
  initViewerInput();
  initDrop();
  initKeys();
  // The page's scrollbar look (see src/browser/js/scrollbar.js) also applies to the page list.
  window.__poofSbTarget?.($("scroll"));
  buildHome();
  const params = new URLSearchParams(location.search);
  const source = params.get("u");
  const handoff = params.get("h");
  if (handoff) openHandoff(handoff);
  else if (source) openFromAddress(source);
  else showView("home");
}
boot();
