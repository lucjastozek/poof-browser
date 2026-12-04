// Run: node tools/design-model.test.js   (pure logic of ui/devtools/js/dt-design-model.js)
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const file = path.join(__dirname, "../ui/devtools/js/dt-design-model.js");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(file, "utf8") + "\nthis.M = DesignModel;", ctx);
const M = ctx.M;
let failed = 0;
const eq = (a, b, name) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) {
    failed++;
    console.error("FAIL", name, JSON.stringify(a), "!==", JSON.stringify(b));
  }
};
eq(M.shorthand4(12, 24, 12, 24), "12px 24px", "two values");
eq(M.shorthand4(8, 8, 8, 8), "8px", "one value");
eq(M.shorthand4(1, 2, 3, 2), "1px 2px 3px", "three values");
eq(M.shorthand4(1, 2, 3, 4), "1px 2px 3px 4px", "four values");
eq(
  M.parseDecls("color: red; background: url(data:image/png;base64,AAA)"),
  [
    ["color", "red"],
    ["background", "url(data:image/png;base64,AAA)"],
  ],
  "decls",
);
eq(
  M.mergeInline(
    "color: red",
    new Map([
      ["padding", "4px"],
      ["color", "blue"],
    ]),
  ),
  "color: blue; padding: 4px;",
  "merge",
);
eq(
  M.mergeInline("color: red; padding: 4px", new Map([["color", ""]])),
  "padding: 4px;",
  "remove",
);
eq(M.parseColor("rgb(59, 76, 202)"), [59, 76, 202, 1], "rgb");
eq(M.parseColor("rgba(0 0 0 / 50%)"), [0, 0, 0, 0.5], "rgba slash");
eq(M.parseColor("#fff"), [255, 255, 255, 1], "hex3");
eq(M.parseColor("banana"), null, "bad colour");
eq(M.toHex([5, 5, 5]), "#050505", "hex out");
eq(M.rgb2hsv([255, 0, 0]), [0, 1, 1], "HSV red");
eq(M.toHex(M.hsv2rgb(120, 1, 1)), "#00ff00", "HSV green");
eq(M.toHex(M.hsv2rgb(240, 1, 1)), "#0000ff", "HSV blue");
eq(
  M.toHex(M.hsv2rgb(...M.rgb2hsv(M.hsv2rgb(210, 0.5, 0.4)))),
  M.toHex(M.hsv2rgb(210, 0.5, 0.4)),
  "HSV round trip",
);
eq(M.contrast([0, 0, 0], [255, 255, 255]), 21, "contrast max");
eq(M.grade(8.2), "AAA", "grade");
const cs = new M.ChangeSet("color: red");
cs.set("padding", "12px 24px", "16px 24px");
eq(cs.size, 1, "one change");
cs.set("padding", "12px 24px", "12px 24px");
eq(cs.size, 0, "change undone by setting it back");
cs.set("border-radius", "8px", "12px");
eq(
  cs.write(new Map([["border-radius", "12px"]])),
  "color: red; border-radius: 12px;",
  "write",
);
eq(cs.reset(), "color: red", "reset");
eq(cs.size, 0, "reset clears");
if (failed) process.exit(1);
console.log("design-model: all passed");
