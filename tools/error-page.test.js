// Run: node tools/error-page.test.js   (ui/error.js, the page written for a failed navigation)
// The browser fills in the placeholders (src/browser/error_page.rs); this test does the same and runs the script
// against a small stand-in for the document and window.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "ui", "error.js"),
  "utf8",
);

// The contract with error_page.rs: exactly these four placeholders, each once.
for (const name of ["ERROR_CODE", "WEB_ERROR", "HTTP_STATUS", "FAILED_URL"]) {
  const count = source.split(`/*${name}*/`).length - 1;
  assert.strictEqual(count, 1, `placeholder /*${name}*/ must appear once`);
}

function element(id) {
  const listeners = {};
  return {
    id,
    textContent: "",
    className: "",
    disabled: false,
    hidden: false,
    children: [],
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
    click() {
      (listeners.click || []).forEach((fn) => fn({}));
    },
  };
}

// Renders the page the way error_page.rs does: JSON for the strings, plain numbers for the statuses.
function render({
  code = "HTTP 404",
  web = 0,
  http = 0,
  url = "https://example.test/missing",
  history = 3,
} = {}) {
  const filled = source
    .replace("/*ERROR_CODE*/", JSON.stringify(code))
    .replace("/*WEB_ERROR*/", String(web))
    .replace("/*HTTP_STATUS*/", String(http))
    .replace("/*FAILED_URL*/", JSON.stringify(url));

  const elements = {};
  const document = {
    title: "",
    getElementById(id) {
      return (elements[id] ||= element(id));
    },
    createElement(tag) {
      return element(tag);
    },
  };
  const location = {
    replaced: null,
    reloaded: false,
    replace(to) {
      this.replaced = to;
    },
    reload() {
      this.reloaded = true;
    },
  };
  const window = {
    location,
    history: {
      length: history,
      backed: false,
      back() {
        this.backed = true;
      },
    },
  };
  vm.runInNewContext(filled, { document, window });
  return {
    document,
    window,
    location,
    el: (id) => document.getElementById(id),
  };
}

const cases = [];
function test(name, fn) {
  cases.push({ name, fn });
}

test("a missing page says so and leads with going back", () => {
  const page = render({ code: "HTTP 404", http: 404 });
  assert.strictEqual(
    page.el("heading").textContent,
    "This page doesn't exist.",
  );
  assert.strictEqual(page.el("error-number").textContent, "HTTP 404");
  assert.strictEqual(page.el("error-code").textContent, "HTTP 404");
  assert.strictEqual(
    page.el("details-copy").textContent,
    "The server couldn't find this page.",
  );
  assert.strictEqual(page.el("go-back").className, "button primary");
  assert.strictEqual(page.el("retry").className, "button secondary");
  assert.strictEqual(page.el("hints").children.length, 2);
  assert.strictEqual(page.document.title, "This page doesn't exist. · poof");
});

test("a removed page is told apart from a missing one", () => {
  const page = render({ code: "HTTP 410", http: 410 });
  assert.strictEqual(
    page.el("heading").textContent,
    "This page has been removed.",
  );
});

test("a server error says the site has a problem and leads with trying again", () => {
  const page = render({ code: "HTTP 503", http: 503 });
  assert.strictEqual(
    page.el("heading").textContent,
    "The site is having a moment.",
  );
  assert.strictEqual(
    page.el("details-copy").textContent,
    "The server is temporarily unavailable.",
  );
  assert.strictEqual(page.el("retry").className, "button primary");
});

test("unlisted HTTP statuses get a plain line with the number", () => {
  const page = render({ code: "HTTP 418", http: 418 });
  assert.strictEqual(
    page.el("details-copy").textContent,
    "The server responded with HTTP 418.",
  );
  assert.strictEqual(
    page.el("heading").textContent,
    "The site couldn't process this request.",
  );
});

test("sign-in, forbidden and rate-limit statuses each get their own heading", () => {
  assert.strictEqual(
    render({ code: "HTTP 401", http: 401 }).el("heading").textContent,
    "Sign-in is needed.",
  );
  assert.strictEqual(
    render({ code: "HTTP 403", http: 403 }).el("heading").textContent,
    "You can't open this page.",
  );
  assert.strictEqual(
    render({ code: "HTTP 429", http: 429 }).el("heading").textContent,
    "Too many requests for now.",
  );
});

test("a certificate problem is a security warning that leads with going back", () => {
  const page = render({ code: "ERR_CERT_DATE_INVALID", web: 2 });
  assert.strictEqual(
    page.el("heading").textContent,
    "Your connection isn't private",
  );
  assert.strictEqual(page.el("go-back").className, "button primary");
  assert.strictEqual(page.el("retry").className, "button secondary");
  assert.strictEqual(
    page.el("details-copy").textContent,
    "The site's security certificate has expired. Check your device's date and time.",
  );
  assert.strictEqual(
    page.el("error-code").textContent,
    "ERR_CERT_DATE_INVALID · code 2",
  );
});

test("a security warning with no history to go back to leads with trying again", () => {
  const page = render({ code: "ERR_CERT_INVALID", web: 5, history: 1 });
  assert.strictEqual(page.el("go-back").disabled, true);
  assert.strictEqual(page.el("retry").className, "button primary");
});

test("network failures say the site cannot be reached", () => {
  for (const web of [6, 9, 10, 11, 12, 13]) {
    const page = render({ code: "ERR_X", web });
    assert.strictEqual(
      page.el("heading").textContent,
      "This site can't be reached",
      `web error ${web}`,
    );
  }
  const dns = render({ code: "ERR_NAME_NOT_RESOLVED", web: 13 });
  assert.strictEqual(
    dns.el("details-copy").textContent,
    "The browser couldn't find that address.",
  );
  assert.strictEqual(
    dns.el("error-code").textContent,
    "ERR_NAME_NOT_RESOLVED · code 13",
  );
});

test("timeouts, redirect loops and sign-in failures are told apart", () => {
  assert.strictEqual(
    render({ code: "ERR_TIMED_OUT", web: 7 }).el("heading").textContent,
    "The site took too long to answer",
  );
  assert.strictEqual(
    render({ code: "ERR_TOO_MANY_REDIRECTS", web: 15 }).el("heading")
      .textContent,
    "This page kept sending you elsewhere.",
  );
  assert.strictEqual(
    render({ code: "ERR_INVALID_AUTH_CREDENTIALS", web: 17 }).el("heading")
      .textContent,
    "Sign-in is needed.",
  );
});

test("an unknown browser error gets the general page", () => {
  const page = render({ code: "ERR_FAILED", web: 0 });
  assert.strictEqual(
    page.el("heading").textContent,
    "This page wandered out of reach.",
  );
  assert.strictEqual(
    page.el("details-copy").textContent,
    "The browser couldn't complete this request.",
  );
  assert.strictEqual(
    page.el("hints").hidden,
    true,
    "no hints for the general page",
  );
});

test("the HTTP status wins over a web error code that came with it", () => {
  const page = render({ code: "HTTP 404", web: 8, http: 404 });
  assert.strictEqual(
    page.el("heading").textContent,
    "This page doesn't exist.",
  );
});

test("Try again loads the failed address when it is a web address", () => {
  const page = render({ url: "https://example.test/a?b=1" });
  page.el("retry").click();
  assert.strictEqual(page.location.replaced, "https://example.test/a?b=1");
  assert.strictEqual(page.location.reloaded, false);
});

test("Try again reloads when there is no web address to load", () => {
  const page = render({ url: "" });
  page.el("retry").click();
  assert.strictEqual(page.location.reloaded, true);
  assert.strictEqual(page.location.replaced, null);
});

test("Go back goes back when there is history", () => {
  const page = render({ history: 2 });
  assert.strictEqual(page.el("go-back").disabled, false);
  page.el("go-back").click();
  assert.strictEqual(page.window.history.backed, true);
});

test("Go back is disabled without history", () => {
  const page = render({ history: 1 });
  assert.strictEqual(page.el("go-back").disabled, true);
});

test("the failed address is shown as text, never as markup", () => {
  const hostile = 'https://example.test/<img src=x onerror="alert(1)">';
  const page = render({ url: hostile });
  assert.strictEqual(page.el("address").textContent, hostile);
  assert.strictEqual(page.el("address").children.length, 0);
});

test("an empty address says it is unavailable", () => {
  assert.strictEqual(
    render({ url: "" }).el("address").textContent,
    "Address unavailable",
  );
});

let failures = 0;
for (const { name, fn } of cases) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n     ${error.message}`);
  }
}
console.log(`\n${cases.length - failures} of ${cases.length} passed`);
if (failures) process.exit(1);
