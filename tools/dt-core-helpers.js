// The DevTools smoke tests load only the small DOM helpers of dt-core.js. Its protocol
// transport is replaced by each test's stub, so the transport is not loaded.
const fs = require("fs");

const CORE = "ui/devtools/js/dt-core.js";
const HELPERS = ["h", "textButton", "segmented"];

function functionSource(source, name) {
  const start = source.search(new RegExp(`^function ${name}\\(`, "m"));
  if (start < 0) throw new Error(`dt-core.js has no function ${name}`);
  let depth = 0;
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0)
      return source.slice(start, i + 1);
  }
  throw new Error(`unclosed function ${name}`);
}

function coreHelpersSource() {
  const source = fs.readFileSync(CORE, "utf8");
  return HELPERS.map((name) => functionSource(source, name)).join("\n");
}

module.exports = { coreHelpersSource };
