/* DevTools panel: the review dialog of the Design tab. It says in plain words what changed, how
   far it reaches, and shows the exact code change before anything is written. Native code builds
   the diff; the panel only shows it (as text) and asks for the write by the plan's number. */
"use strict";

const DesignReview = (() => {
  let overlay = null;
  let spec = null;
  let body = null;
  let codeBox = null;
  let writeButton = null;
  let copyButton = null;
  let diffText = "";
  let returnFocus = null;

  const CONFIDENCE = {
    exact: ["Exact match", "ok"],
    likely: ["Likely match, check the diff", "warn"],
  };

  function close() {
    if (overlay) overlay.remove();
    overlay = null;
    spec = null;
    codeBox = null;
    const target = returnFocus;
    returnFocus = null;
    if (target && target.isConnected) target.focus();
  }

  function section(title) {
    const el = h("section", "dt-d-rsec");
    el.append(h("div", "dt-d-title", title));
    return el;
  }

  function changesList() {
    const box = section("What you changed");
    for (const change of spec.changes) {
      const line = h("div", "dt-d-change");
      line.append(
        h("span", "dt-d-clabel", change.label),
        h("span", "dt-d-mono dt-d-from", change.before),
        h("span", "dt-d-arrow", "→"),
        h("span", "dt-d-mono", change.after),
        h("span", "dt-d-css", change.css),
      );
      box.append(line);
    }
    return box;
  }

  function scopeNote() {
    const note = section("Change scope");
    let description =
      spec.scope === "one"
        ? "Only this element. The change stays in poof as a Boost; your project files are not changed."
        : "Every element matched by the selected rule will receive these changes.";
    if (spec.scope === "all" && spec.affected) {
      const total = spec.affected
        .filter((count) => count >= 0)
        .reduce((sum, count) => sum + count, 0);
      if (total) description += " Matches " + total + " elements on this page.";
    }
    note.append(h("div", "dt-d-note", description));
    return note;
  }

  function diffBlock(file) {
    const box = h("div", "dt-d-file");
    const head = h("div", "dt-d-fhead");
    const [text, kind] = CONFIDENCE[file.confidence] || ["Unknown", "warn"];
    head.append(
      h("span", "dt-d-mono", file.path),
      h("span", "dt-d-chip " + kind, text),
    );
    box.append(head);
    const lines = h("div", "dt-d-diff");
    for (const line of file.diff.split("\n")) {
      const kindOf = line.startsWith("+")
        ? " add"
        : line.startsWith("-")
          ? " del"
          : line.startsWith("@@")
            ? " hunk"
            : "";
      lines.append(h("div", "dt-d-ln dt-d-mono" + kindOf, line || " "));
    }
    box.append(lines, h("div", "dt-d-note", file.how));
    return box;
  }

  function codeSection() {
    codeBox = section("The code change");
    codeBox.append(h("div", "dt-d-note", "Looking for your source files…"));
    return codeBox;
  }

  function buttons() {
    const row = h("div", "dt-d-rbuttons");
    const make = (text, cls, onClick) => {
      const el = h("button", "dt-btn" + (cls ? " " + cls : ""), text);
      el.type = "button";
      el.addEventListener("click", onClick);
      return el;
    };
    row.append(make("Cancel", "", close));
    if (spec.mode === "code") {
      copyButton = make("Copy diff", "", () => copyText(diffText));
      copyButton.disabled = true;
      writeButton = make("Write to code", "primary", () => {
        post({ t: "write", id: spec.id });
        close();
      });
      writeButton.disabled = true;
      row.append(copyButton, writeButton);
    } else {
      row.append(
        make("Copy CSS", "", () => copyText(spec.css || "")),
        make("Keep as Boost", "primary", () => {
          post({ t: "boost", rules: spec.rules });
          close();
        }),
      );
    }
    return row;
  }

  function open(next) {
    close();
    spec = next;
    diffText = "";
    returnFocus = document.activeElement;
    overlay = h("div", "dt-modal");
    const box = h("div", "dt-d-dialog");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const heading = {
      code: "Review before it's written to your code",
      boost: "Keep these changes as a Boost",
      none: "No source rule found for this element",
    }[spec.mode];
    const title = h("h2", "dt-d-dtitle", heading);
    title.id = "dt-d-dialog-title";
    box.setAttribute("aria-labelledby", title.id);
    box.append(title);
    body = h("div", "dt-d-rbody");
    if (spec.mode === "none") {
      body.append(
        h(
          "div",
          "dt-d-note",
          "Its styles come from a script, an inline style or a rule poof cannot trace to a file. You can keep the change as a Boost for this site instead.",
        ),
      );
    } else if (spec.mode === "boost") {
      body.append(
        h(
          "div",
          "dt-d-note",
          "A Boost is only in your poof, on this site. Nothing on the web page's server changes.",
        ),
      );
    } else {
      body.append(
        h(
          "div",
          "dt-d-note",
          "Nothing on your disk changes until you press Write to code.",
        ),
      );
    }
    if (spec.mode !== "none") body.append(scopeNote());
    body.append(changesList());
    if (spec.mode === "code") body.append(codeSection());
    if (spec.mode === "boost") body.append(h("pre", "dt-d-code", spec.css));
    if (spec.unmapped)
      body.append(
        h(
          "div",
          "dt-d-note",
          spec.unmapped +
            " change(s) have no stylesheet rule and will not be written.",
        ),
      );
    const foot = spec.mode === "none" ? makeNone() : buttons();
    box.append(body, foot);
    overlay.append(box);
    overlay.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [
        ...overlay.querySelectorAll(
          'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ];
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    overlay.addEventListener(
      "pointerdown",
      (event) => event.target === overlay && close(),
    );
    document.body.append(overlay);
    const first = overlay.querySelector(".dt-btn");
    if (first) first.focus();
  }

  function makeNone() {
    const row = h("div", "dt-d-rbuttons");
    const cancel = h("button", "dt-btn", "Cancel");
    const boost = h("button", "dt-btn primary", "Keep as Boost");
    for (const el of [cancel, boost]) el.type = "button";
    cancel.addEventListener("click", close);
    boost.addEventListener("click", () => {
      const go = spec.boost;
      close();
      go();
    });
    row.append(cancel, boost);
    return row;
  }

  /** Native code answered with the plan: the diff to show, or why there is none. */
  function fill(result) {
    if (!overlay || !spec || !codeBox || spec.id !== result.id) return;
    const code = codeBox;
    code.textContent = "";
    code.append(h("div", "dt-d-title", "The code change"));
    if (!result.ok) {
      code.append(
        h("div", "dt-err", result.why || "Could not plan the change."),
      );
      return;
    }
    diffText = result.files.map((f) => f.path + "\n" + f.diff).join("\n\n");
    for (const file of result.files) code.append(diffBlock(file));
    if (result.root) {
      const line = h("div", "dt-d-note");
      line.append(
        document.createTextNode("Project: "),
        h("span", "dt-d-mono", result.root),
        document.createTextNode(" (" + (result.rootHow || "") + ")"),
      );
      code.append(line);
    }
    const unsure = result.files.some((f) => f.confidence !== "exact");
    writeButton.disabled = false;
    copyButton.disabled = false;
    if (!unsure) writeButton.focus();
  }

  return { open, fill, close };
})();
