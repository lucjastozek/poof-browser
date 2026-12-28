/* Remembers where you were in each PDF (page, zoom, rotation, side panel, dark pages), keyed by
   a hash of the file itself, so renamed or moved copies are recognised and edited ones are not. */
"use strict";

const Memory = { key: null, restoring: false, timer: 0, saves: 0 };
const MEM_PREFIX = "poofpdf:pos:";
const MEM_MAX = 300;
const MEM_PRUNE_EVERY = 25;
const REMEMBER_DELAY_MS = 500;
const LAYOUT_WAIT_FRAMES = 180;
const RESTORE_SETTLE_MS = 700;
/* Files above HASH_FULL_LIMIT are hashed from their head, middle and tail, plus their length. */
const HASH_FULL_LIMIT = 32 << 20;
const HASH_PART = 8 << 20;

/* SHA-256 of the file (of the head, middle and tail for very large ones). */
async function fileHash(bytes) {
  let data = bytes;
  if (bytes.length > HASH_FULL_LIMIT) {
    const part = HASH_PART;
    const mid = (bytes.length >> 1) - (part >> 1);
    data = new Uint8Array(part * 3 + 8);
    data.set(bytes.subarray(0, part), 0);
    data.set(bytes.subarray(mid, mid + part), part);
    data.set(bytes.subarray(bytes.length - part), part * 2);
    new DataView(data.buffer).setFloat64(part * 3, bytes.length);
  }
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function rememberNow() {
  if (!Memory.key || Memory.restoring || !V.doc || !V.tops.length) return;
  const a = anchorAt(scrollBox().scrollTop);
  const record = {
    t: Date.now(),
    n: V.doc.n,
    i: a.i,
    f: Math.round(a.f * 1e4) / 1e4,
    zoom: V.zoomMode,
    rot: V.rotation,
    side: !$("side").hidden,
    tab: Panels.tab,
    dark: $("scroll").classList.contains("dark-pages"),
  };
  try {
    localStorage.setItem(MEM_PREFIX + Memory.key, JSON.stringify(record));
    if (++Memory.saves % MEM_PRUNE_EVERY === 1) pruneMemory();
  } catch (_) {}
}
const rememberSoon = () => {
  clearTimeout(Memory.timer);
  Memory.timer = setTimeout(rememberNow, REMEMBER_DELAY_MS);
};
/* Keeps the newest MEM_MAX records. */
function pruneMemory() {
  try {
    const all = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(MEM_PREFIX)) continue;
      let t = 0;
      try {
        t = JSON.parse(localStorage.getItem(k)).t || 0;
      } catch (_) {}
      all.push([k, t]);
    }
    all.sort((a, b) => b[1] - a[1]);
    all.slice(MEM_MAX).forEach(([k]) => localStorage.removeItem(k));
  } catch (_) {}
}

/* The viewer is laid out only once its view is showing. */
async function untilLaidOut(doc) {
  for (let i = 0; i < LAYOUT_WAIT_FRAMES; i++) {
    if (V.doc !== doc) return false;
    if (view === "viewer" && V.tops.length && scrollBox().clientHeight > 0)
      return true;
    await frame();
  }
  return false;
}

V.on("doc", async (doc) => {
  Memory.key = null;
  Memory.restoring = true;
  let key;
  try {
    key = await fileHash(doc.bytes);
  } catch (_) {
    Memory.restoring = false;
    return;
  }
  if (V.doc !== doc) return;
  Memory.key = key;
  let record = null;
  try {
    record = JSON.parse(localStorage.getItem(MEM_PREFIX + key) || "null");
  } catch (_) {}
  if (!record || record.n !== doc.n || !(await untilLaidOut(doc))) {
    Memory.restoring = false;
    return;
  }
  if (record.rot) V.rotation = record.rot;
  if (record.zoom != null) V.zoomMode = record.zoom;
  $("scroll").classList.toggle("dark-pages", !!record.dark);
  relayout(false);
  if (record.side && $("side").hidden) toggleSidePanel(true);
  if (record.side && record.tab && Panels.show) Panels.show(record.tab);
  goToPage(record.i + 1, record.f);
  rerenderAll();
  if (record.i > 0)
    toast(`Back on page ${record.i + 1}`, 5000, {
      label: "Start over",
      run: () => goToPage(1),
    });
  // Scroll events caused by restoring must not overwrite the record.
  setTimeout(() => (Memory.restoring = false), RESTORE_SETTLE_MS);
});

scrollBox().addEventListener("scroll", rememberSoon, { passive: true });
V.on("zoom", rememberSoon);
V.on("page", rememberSoon);
addEventListener("pagehide", rememberNow);
document.addEventListener(
  "visibilitychange",
  () => document.hidden && rememberNow(),
);
{
  // These change state without a scroll or zoom event.
  const toggle = toggleSidePanel;
  toggleSidePanel = (force) => (toggle(force), rememberSoon());
  const rotate = rotateView;
  rotateView = (deg) => (rotate(deg), rememberSoon());
}
