// Run: node tools/tools-menu.test.js (the page tools menu: which items a page offers, what they send, and the
// rows the native popover is sent)
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const sent = [];
const ctx = {
  URL,
  go: (cmd) => sent.push(["go", cmd]),
  openExtensions: () => sent.push(["openExtensions"]),
};
vm.createContext(ctx);
const source = (file) =>
  fs.readFileSync(path.join(__dirname, "..", file), "utf8");
vm.runInContext(
  source("ui/scripts/core/menu-keys.js") +
    "\n" +
    source("ui/scripts/views/tools-menu.js") +
    "\nthis.toolsMenu = { isPdfUrl, pageToolItems, toolRowsForPopover };" +
    "\nthis.keys = { menuKeyTarget };",
  ctx,
);
const { isPdfUrl, pageToolItems, toolRowsForPopover } = ctx.toolsMenu;
const { menuKeyTarget } = ctx.keys;

const CHORDS = {
  capture: "Ctrl+Shift+S",
  devtools_toggle: "F12",
  reading_view: "F9",
  device_mode: "Ctrl+Shift+M",
};
const chordOf = (id) => CHORDS[id] || "";
const PAGE = { active: "t1", url: "https://example.com/" };
const PDF = { active: "t1", url: "poofpdf://localhost/paper.pdf" };
const NO_PAGE = { active: null, url: "" };

let failures = 0;
function check(name, ok) {
  if (!ok) failures++;
  console.log((ok ? "ok   " : "FAIL ") + name);
}
const labels = (items) =>
  items.map((i) => (typeof i === "string" ? "-" : i.label));
const find = (items, label) => items.find((i) => i.label === label);
const iconMarkup = (name) => `<svg data-icon="${name}"></svg>`;

// Which pages count as the PDF viewer.
check(
  "poofpdf://localhost is the PDF viewer",
  isPdfUrl("poofpdf://localhost/x.pdf"),
);
check(
  "poofpdf.localhost is the PDF viewer",
  isPdfUrl("https://poofpdf.localhost/abc"),
);
check(
  "a .pdf over https is the PDF viewer",
  isPdfUrl("https://example.com/Paper.PDF"),
);
check("a web page is not", !isPdfUrl("https://example.com/page"));
check(
  "an empty or broken address is not",
  !isPdfUrl("") && !isPdfUrl(undefined) && !isPdfUrl("not a url"),
);

// A page: everything is live, and every item shows its chord.
{
  const items = pageToolItems(PAGE, chordOf);
  check(
    "a page offers capture, reading, device, devtools, separator, extensions",
    labels(items).join("|") ===
      "Take a screenshot|Reading view|Device mode|Developer tools|-|Extensions",
  );
  check(
    "no item is disabled on a page",
    items.every((i) => typeof i === "string" || !i.disabled),
  );
  check(
    "capture shows its chord",
    find(items, "Take a screenshot").hint === "Ctrl+Shift+S",
  );
  check(
    "devtools shows its chord",
    find(items, "Developer tools").hint === "F12",
  );
  check(
    "reading view reads its own binding",
    find(items, "Reading view").hint === "F9",
  );
  check(
    "a missing chord leaves no hint",
    !find(
      pageToolItems(PAGE, () => ""),
      "Developer tools",
    ).hint,
  );
}

// Each item sends the command its old topbar button sent.
{
  const items = pageToolItems(PAGE, chordOf);
  sent.length = 0;
  find(items, "Take a screenshot").run();
  find(items, "Reading view").run();
  find(items, "Device mode").run();
  find(items, "Developer tools").run();
  find(items, "Extensions").run();
  check(
    "items send the commands the old buttons sent",
    JSON.stringify(sent) ===
      JSON.stringify([
        ["go", { cmd: "capture" }],
        ["go", { cmd: "reading_toggle" }],
        ["go", { cmd: "device_toggle" }],
        ["go", { cmd: "devtools_toggle" }],
        ["openExtensions"],
      ]),
  );
}

// No page: the page actions are off, and Extensions still works, as before.
{
  const items = pageToolItems(NO_PAGE, chordOf);
  const off = [
    "Take a screenshot",
    "Reading view",
    "Device mode",
    "Developer tools",
  ];
  check(
    "with no page every page action is off",
    off.every((l) => find(items, l).disabled),
  );
  check(
    "with no page Extensions stays live",
    !find(items, "Extensions").disabled,
  );
  check(
    "a missing state does not throw",
    pageToolItems(null, chordOf).length === 6,
  );
}

// The PDF viewer: nothing to capture or read, and no devtools; device mode still works.
{
  const items = pageToolItems(PDF, chordOf);
  check(
    "the PDF viewer has no developer tools item",
    !find(items, "Developer tools"),
  );
  check(
    "the PDF viewer cannot be captured",
    find(items, "Take a screenshot").disabled,
  );
  check(
    "the PDF viewer has no reading view",
    find(items, "Reading view").disabled,
  );
  check(
    "device mode stays live on the PDF viewer",
    !find(items, "Device mode").disabled,
  );
}

// The native popover is sent the rows, not the functions: separators, icons as markup, tints and chords, and
// disabled rows stay disabled.
{
  const rows = toolRowsForPopover(pageToolItems(PAGE, chordOf), iconMarkup);
  check(
    "popover rows keep their order and separator",
    rows.map((r) => (typeof r === "string" ? r : r.label)).join("|") ===
      "Take a screenshot|Reading view|Device mode|Developer tools|-|Extensions",
  );
  check(
    "a popover row carries its icon as markup",
    rows[0].icon === '<svg data-icon="camera"></svg>',
  );
  check(
    "a popover row carries its tint and chord",
    rows[0].tint === "--tool-capture" && rows[0].hint === "Ctrl+Shift+S",
  );
  check(
    "a popover row carries no run function",
    rows.every((r) => typeof r === "string" || !("run" in r)),
  );
  check(
    "a disabled popover row stays disabled",
    toolRowsForPopover(pageToolItems(NO_PAGE, chordOf), iconMarkup)[0]
      .disabled === true,
  );
}

// The arrow keys move between the rows of a menu.
check(
  "arrow down wraps to the first row",
  menuKeyTarget("ArrowDown", 3, 2) === 0,
);
check("arrow up wraps to the last row", menuKeyTarget("ArrowUp", 3, 0) === 2);
check(
  "home and end go to the ends",
  menuKeyTarget("Home", 3, 2) === 0 && menuKeyTarget("End", 3, 0) === 2,
);
check("with no rows nothing moves", menuKeyTarget("ArrowDown", 0, -1) === -1);
check("other keys do not move the focus", menuKeyTarget("a", 3, 1) === -1);

console.log(failures ? `\n${failures} failing` : "\nall passed");
process.exit(failures ? 1 : 0);
