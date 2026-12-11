// Run: node tools/css-selector.test.js   (pure logic of ui/devtools/js/dt-selector.js)
// The page's own count is replaced by a small matcher for the selector forms the planner makes:
// `tag`, `tag.class`, `#id`, `tag:nth-of-type(n)`, `*:nth-child(n)`, joined by `>` or a space.
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(
    path.join(__dirname, "../ui/devtools/js/dt-selector.js"),
    "utf8",
  ) + "\nthis.CssSelector = CssSelector;",
  ctx,
);
const CssSelector = ctx.CssSelector;

let failed = 0;
const eq = (a, b, name) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    failed++;
    console.error("FAIL", name, JSON.stringify(a), "!==", JSON.stringify(b));
  }
};
/** Whether the selector picks out exactly `node` (compared by identity; nodes are circular). */
const picksOnly = (root, selector, node) => {
  const hits = matchesOf(root, selector);
  return hits.length === 1 && hits[0] === node;
};
const ok = (cond, name) => {
  if (!cond) {
    failed++;
    console.error("FAIL", name);
  }
};

/* ----- a tree shaped like the DevTools DOM model ----- */

function element(local, attrs, kids) {
  return {
    type: 1,
    local,
    name: local.toUpperCase(),
    attrs: Object.entries(attrs || {}),
    value: "",
    pseudo: "",
    parent: null,
    kids: (kids || []).map((kid) => kid),
  };
}
/** Links parents, and gives the document node at the top. */
function document(top) {
  const root = {
    type: 9,
    local: "",
    name: "#document",
    attrs: [],
    value: "",
    pseudo: "",
    parent: null,
    kids: [top],
  };
  const link = (node, parent) => {
    node.parent = parent;
    for (const kid of node.kids) link(kid, node);
  };
  link(root, null);
  return root;
}
function elements(root) {
  const out = [];
  const walk = (node) => {
    if (node.type === 1) out.push(node);
    for (const kid of node.kids) walk(kid);
  };
  walk(root);
  return out;
}

/* ----- the matcher for the planner's selector forms ----- */

const COMPOUND =
  /^(?:(\*|[A-Za-z][\w-]*)|#([A-Za-z][\w-]*))((?:\.[A-Za-z][\w-]*)*)(?::nth-of-type\((\d+)\)|:nth-child\((\d+)\))?$/;
const attrOf = (el, name) =>
  ((el.attrs || []).find((pair) => pair[0] === name) || [])[1] || "";
function compound(text) {
  const m = COMPOUND.exec(text);
  if (!m) throw new Error("selector form not handled by the test: " + text);
  const [, tag, id, classText, nthType, nthChild] = m;
  const classes = classText ? classText.slice(1).split(".") : [];
  return (el) => {
    if (tag && tag !== "*" && el.local !== tag) return false;
    if (id !== undefined && attrOf(el, "id") !== id) return false;
    const have = attrOf(el, "class").split(/\s+/);
    if (!classes.every((c) => have.includes(c))) return false;
    const siblings = el.parent.kids.filter((k) => k.type === 1);
    if (nthType !== undefined) {
      const same = siblings.filter((k) => k.local === el.local);
      return same.indexOf(el) + 1 === Number(nthType);
    }
    if (nthChild !== undefined)
      return siblings.indexOf(el) + 1 === Number(nthChild);
    return true;
  };
}
function parse(selector) {
  const out = [];
  let child = false;
  for (const token of selector.split(/\s+/)) {
    if (token === ">") {
      child = true;
      continue;
    }
    out.push({
      child: out.length > 0 && child,
      test: compound(token),
    });
    child = false;
  }
  return out;
}
function matchesAt(el, parts, at) {
  if (!parts[at].test(el)) return false;
  if (at === 0) return true;
  if (parts[at].child)
    return el.parent.type === 1 && matchesAt(el.parent, parts, at - 1);
  for (let up = el.parent; up && up.type === 1; up = up.parent)
    if (matchesAt(up, parts, at - 1)) return true;
  return false;
}
/** The elements of `root` that `selector` matches. */
function matchesOf(root, selector) {
  const parts = parse(selector);
  return elements(root).filter((el) => matchesAt(el, parts, parts.length - 1));
}

/* ----- checks ----- */

/** For every element: each candidate reaches it, the full path picks only it, and pick() finds it. */
function checkEverywhere(root, label) {
  for (const node of elements(root)) {
    const found = CssSelector.plan(node);
    const counts = found.candidates.map((sel) => matchesOf(root, sel).length);
    for (const sel of found.candidates)
      ok(
        matchesOf(root, sel).includes(node),
        label + ": candidate misses its element: " + sel,
      );
    ok(
      picksOnly(root, found.fallback, node),
      label + ": full path is not exact: " + found.fallback,
    );
    const chosen = CssSelector.pick(found, counts);
    ok(
      picksOnly(root, chosen, node),
      label + ": pick() chose a selector that is not exact: " + chosen,
    );
  }
}

// A page with a unique id, a repeated class and a state class.
const list = element("div", { id: "tabs" }, [
  element("div", { class: "row" }, [element("span", { class: "ttl" }, [])]),
  element("div", { class: "row on" }, [element("span", { class: "ttl" }, [])]),
]);
const page = document(
  element("html", {}, [
    element("body", {}, [
      element("div", { class: "app shell" }, [
        element("header", {}, [
          element("button", { class: "btn" }, []),
          element("button", { class: "btn" }, []),
        ]),
        list,
      ]),
    ]),
  ]),
);
const second = elements(page).filter((el) => el.local === "span")[1];
const found = CssSelector.plan(second);
const shortest = CssSelector.pick(
  found,
  found.candidates.map((s) => matchesOf(page, s).length),
);
ok(picksOnly(page, shortest, second), "shortest selector picks the element");
eq(
  shortest,
  "div:nth-of-type(2) span",
  "shortest unique selector: the second row's span (the state class .on is never used)",
);
eq(
  found.fallback,
  "html > body > div > #tabs > div:nth-of-type(2) > span",
  "full path: each step is only as specific as its siblings need",
);
const button = elements(page).filter((el) => el.local === "button")[1];
const buttonPlan = CssSelector.plan(button);
eq(
  CssSelector.pick(
    buttonPlan,
    buttonPlan.candidates.map((s) => matchesOf(page, s).length),
  ),
  "button:nth-of-type(2)",
  "two identical buttons: the position is what tells them apart",
);

// A duplicated id must not be trusted on its own (the old code stopped there and matched two).
const dupes = document(
  element("html", {}, [
    element("body", {}, [
      element("section", { id: "main" }, [element("p", {}, [])]),
      element("section", { id: "main" }, [element("p", { class: "x" }, [])]),
    ]),
  ]),
);
const dupeTarget = elements(dupes).filter((el) => el.local === "p")[1];
const dupePlan = CssSelector.plan(dupeTarget);
const dupeCounts = dupePlan.candidates.map((s) => matchesOf(dupes, s).length);
ok(
  picksOnly(dupes, CssSelector.pick(dupePlan, dupeCounts), dupeTarget),
  "duplicate id is not used alone",
);

// Counts unknown (the page could not be asked): the always-exact full path is copied.
eq(CssSelector.pick(found, null), found.fallback, "no counts: full path");

// Random trees with repeated tags, classes and ids, to catch what the fixed cases miss.
let seed = 11;
const rnd = () =>
  (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (list) => list[Math.floor(rnd() * list.length)];
function randomTree(depth) {
  const attrs = {};
  if (rnd() < 0.5)
    attrs.class = [
      pick(["row", "on", "btn", "card"]),
      pick(["row", "on", "x", ""]),
    ]
      .filter(Boolean)
      .join(" ");
  if (rnd() < 0.2) attrs.id = pick(["a", "b", "a"]);
  const kids = [];
  if (depth < 4)
    for (let i = 0, n = Math.floor(rnd() * 4); i < n; i++)
      kids.push(randomTree(depth + 1));
  return element(pick(["div", "span", "li", "ul", "p"]), attrs, kids);
}
for (let trial = 0; trial < 150; trial++) {
  const tree = document(
    element("html", {}, [element("body", {}, [randomTree(0)])]),
  );
  checkEverywhere(tree, "random tree " + trial);
}

if (failed) {
  console.error(failed + " check(s) failed");
  process.exit(1);
}
console.log("css-selector tests passed");
