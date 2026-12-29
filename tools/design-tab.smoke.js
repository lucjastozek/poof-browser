// Smoke test of the Design tab with a stub DOM and stub protocol (no browser needed).
// Run from the repository root: node tools/design-tab.smoke.js
const {
  El,
  document,
  calls,
  cdp,
  posted,
  ctx,
  stubState,
} = require("./design-tab.stubs.js");

(async () => {
  const root = new El("section");
  document.body.append(root);
  ctx.Design.build(root);
  if (root.children[1].children.length) {
    console.error(
      "scope controls should be hidden before an element is selected",
    );
    process.exit(1);
  }
  await ctx.Design.setVisible(true);
  const initialPeek = root.children[0].children[1];
  if (
    !initialPeek ||
    !initialPeek.textContent.includes("Choose an element to edit.")
  ) {
    console.error("picker guidance missing when there is no selected element");
    process.exit(1);
  }
  for (const listener of document.listeners.keydown || [])
    listener({ key: "Alt" });
  if (
    !calls.some(
      ([method, params]) =>
        method === "Runtime.evaluate" &&
        params.expression === "window.__poofLens&&window.__poofLens.start()",
    )
  ) {
    console.error(
      "Alt pressed in the active Design panel should start page aiming",
    );
    process.exit(1);
  }
  const panelAimMode = calls
    .filter((c) => c[0] === "Overlay.setInspectMode")
    .pop();
  if (!panelAimMode || panelAimMode[1].mode !== "searchForNode") {
    console.error(
      "trusted Alt input from the Design panel should enable inspection",
    );
    process.exit(1);
  }
  for (const listener of document.listeners.keyup || [])
    listener({ key: "Alt" });
  if (
    !calls.some(
      ([method, params]) =>
        method === "Runtime.evaluate" &&
        params.expression === "window.__poofLens&&window.__poofLens.stop()",
    )
  ) {
    console.error(
      "Alt released in the active Design panel should stop page aiming",
    );
    process.exit(1);
  }
  const stoppedPanelAim = calls
    .filter((c) => c[0] === "Overlay.setInspectMode")
    .pop();
  if (!stoppedPanelAim || stoppedPanelAim[1].mode !== "none") {
    console.error("Alt release in the Design panel should stop inspection");
    process.exit(1);
  }
  const node = {
    type: 1,
    local: "button",
    id: 7,
    backendId: 7,
    attrs: [["class", "btn primary"]],
  };
  ctx.Design.show(node);
  await new Promise((r) => setTimeout(r, 20));
  const text = root.textContent;
  for (const want of [
    "btn",
    "Layout",
    "Padding",
    "Vertical",
    "Horizontal",
    "Corner radius",
    "Fill",
    "Text",
  ])
    if (!text.includes(want)) {
      console.error("MISSING in panel:", want);
      process.exit(1);
    }
  if (
    text.includes("No changes yet") ||
    text.includes("Implement in code") ||
    root.children[3].children.length
  ) {
    console.error(
      "empty footer should not show a count or implementation action",
    );
    process.exit(1);
  }
  console.log("rendered", root.children.length, "parts,", text.length, "chars");
  if (text.includes("What is")) {
    console.error("help card still shown");
    process.exit(1);
  }
  if (!posted.some((m) => m.t === "detect" && m.sheets.length)) {
    console.error("detect not sent");
    process.exit(1);
  }
  const findAll = (e, pred, out = []) => {
    if (pred(e)) out.push(e);
    for (const c of e.children || []) findAll(c, pred, out);
    return out;
  };
  let scope = findAll(root, (e) => e.cls && e.cls.has("dt-d-scope-options"))[0];
  if (!scope || scope.children.length !== 2) {
    console.error("scope control missing");
    process.exit(1);
  }
  const scopeWrap = findAll(root, (e) => e.cls && e.cls.has("dt-d-scope"))[0];
  const head = root.children[1];
  if (
    !scopeWrap ||
    scopeWrap.children.length !== 1 ||
    scopeWrap.children[0] !== scope ||
    scope.attrs["aria-label"] !== "Apply changes to" ||
    scopeWrap.textContent.includes("Apply to") ||
    head.children[0] !== scopeWrap ||
    head.children[1] !==
      findAll(root, (e) => e.cls && e.cls.has("dt-d-controls"))[0]
  ) {
    console.error(
      "scope toggle should be unlabeled and precede the state controls",
    );
    process.exit(1);
  }
  const selectedPeek = findAll(
    root,
    (e) => e.cls && e.cls.has("dt-d-peek-text"),
  )[0];
  if (
    !selectedPeek.textContent.includes("button.btn.primary") ||
    findAll(root, (e) => e.cls && e.cls.has("dt-d-target")).length
  ) {
    console.error(
      "selected element should appear beside the picker without a separate row",
    );
    process.exit(1);
  }
  const controls = findAll(root, (e) => e.cls && e.cls.has("dt-d-controls"))[0];
  const states = findAll(root, (e) => e.cls && e.cls.has("dt-d-states"))[0];
  let views = findAll(root, (e) => e.cls && e.cls.has("dt-d-views"))[0];
  if (
    !controls ||
    controls.children[0] !== states ||
    controls.children[1] !== views ||
    !views ||
    views.children.length !== 2 ||
    views.children.some(
      (button) =>
        !button.children.some((child) => child.tag === "svg") ||
        !button.attrs["aria-label"] ||
        button.textContent,
    )
  ) {
    console.error(
      "state toggle should lead on the left, with accessible icon-only view buttons on the right",
    );
    process.exit(1);
  }
  views.children[1].listeners.click[0]();
  views = findAll(root, (e) => e.cls && e.cls.has("dt-d-views"))[0];
  if (
    views.children[1].attrs["aria-pressed"] !== "true" ||
    !root.children[2].querySelector(".dt-d-codebox")
  ) {
    console.error("Code view button did not switch the panel");
    process.exit(1);
  }
  views.children[0].listeners.click[0]();
  views = findAll(root, (e) => e.cls && e.cls.has("dt-d-views"))[0];
  if (
    views.children[0].attrs["aria-pressed"] !== "true" ||
    !root.children[2].querySelector(".dt-d-section")
  ) {
    console.error("Design view button did not restore the controls");
    process.exit(1);
  }
  scope = findAll(root, (e) => e.cls && e.cls.has("dt-d-scope-options"))[0];
  const pickerButton = findAll(
    root,
    (e) => e.cls && e.cls.has("dt-d-picker-button"),
  )[0];
  if (
    !pickerButton ||
    pickerButton.attrs["aria-label"] !==
      "Pick an element on the page (Ctrl+Shift+C)"
  ) {
    console.error("Design element picker missing or inaccessible");
    process.exit(1);
  }
  if (
    !ctx.DesignModel.HELP.pick[1].includes("Shift+scroll") ||
    root.textContent.includes("Hold Alt over the page")
  ) {
    console.error("picker instructions were not moved to its tooltip");
    process.exit(1);
  }
  pickerButton.listeners.click[0]();
  const pickerMode = calls
    .filter((c) => c[0] === "Overlay.setInspectMode")
    .pop();
  if (
    !pickerButton.classList.contains("on") ||
    pickerButton.attrs["aria-pressed"] !== "true" ||
    !pickerMode ||
    pickerMode[1].mode !== "searchForNode"
  ) {
    console.error("Design picker did not enable page inspection");
    process.exit(1);
  }
  pickerButton.listeners.click[0]();
  if (
    pickerButton.classList.contains("on") ||
    pickerButton.attrs["aria-pressed"] !== "false"
  ) {
    console.error("Design picker did not turn off");
    process.exit(1);
  }
  scope.children[1].listeners.click[0]();
  if (findAll(root.children[3], (e) => e.cls && e.cls.has("primary")).length) {
    console.error("implementation action should stay hidden with no changes");
    process.exit(1);
  }
  scope.children[0].listeners.click[0]();
  if (findAll(root, (e) => e.cls && e.cls.has("dt-d-css")).length) {
    console.error("CSS names should only appear in tooltips");
    process.exit(1);
  }
  const textNode = {
    type: 3,
    id: 9,
    backendId: 9,
    local: "",
    attrs: [],
    parent: node,
  };
  ctx.Design.show(textNode);
  await new Promise((r) => setTimeout(r, 20));
  if (!root.textContent.includes("btn")) {
    console.error("text node should show its element");
    process.exit(1);
  }
  // scrub a padding value (non-live) and check the style write and the change count
  const rows = root.children[2]; // rows area
  const find = (e, pred) => {
    if (pred(e)) return e;
    for (const c of e.children || []) {
      const r = find(c, pred);
      if (r) return r;
    }
    return null;
  };
  const input = find(
    rows,
    (e) => e.tag === "input" && e.attrs["aria-label"] === "Vertical",
  );
  input.value = "168.5";
  input.listeners.change[0]();
  if (input.size < input.value.length + 1) {
    console.error("number input did not size to its value");
    process.exit(1);
  }
  input.value = "16";
  input.listeners.change[0]();
  await new Promise((r) => setTimeout(r, 30));
  const write = calls.filter((c) => c[0] === "DOM.setAttributeValue").pop();
  console.log("style written:", write && write[1].value);
  if (!write || !/padding: 16px 24px/.test(write[1].value)) {
    console.error("padding not written");
    process.exit(1);
  }
  const implementation = find(root.children[3], (e) => e.cls.has("primary"));
  if (
    !implementation ||
    implementation.textContent !== "Implement in code (1 change)" ||
    findAll(root.children[3], (e) => e.cls && e.cls.has("dt-d-count")).length
  ) {
    console.error(
      "change count should be part of the implementation action, with no separate count",
    );
    process.exit(1);
  }
  const hold = find(
    root.children[3],
    (e) => e.tag === "button" && e.textContent === "Hold to compare",
  );
  hold.listeners.keydown[0]({ key: " ", repeat: false, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  if (
    hold.attrs["aria-pressed"] !== "true" ||
    calls.filter((c) => c[0] === "DOM.removeAttribute").length !== 1
  ) {
    console.error("keyboard compare did not show the original style");
    process.exit(1);
  }
  hold.listeners.keyup[0]({ key: " ", preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  if (hold.attrs["aria-pressed"] !== "false") {
    console.error("keyboard compare did not restore the changes");
    process.exit(1);
  }
  // implement → plan message
  const primary = find(root.children[3], (e) => e.cls.has("primary"));
  primary.listeners.click[0]();
  await new Promise((r) => setTimeout(r, 30));
  const plan = posted.find((m) => m.t === "plan");
  console.log("plan sent:", JSON.stringify(plan));
  if (
    !plan ||
    plan.rules[0].selector !== ".btn.primary" ||
    plan.rules[0].media !== false ||
    plan.rules[0].props[0][0] !== "padding"
  ) {
    console.error("bad plan");
    process.exit(1);
  }
  ctx.DesignReview.fill({
    id: plan.id,
    ok: true,
    files: [
      {
        path: "src/app.css",
        confidence: "exact",
        how: "x",
        diff: "@@ -1 +1 @@\n-a\n+b",
      },
    ],
    root: "/p",
  });
  console.log("review filled, no error");
  ctx.Design.onWritten({ ok: true, files: ["src/app.css"] });
  ctx.DesignReview.close();
  const swatch = findAll(root, (e) => e.cls && e.cls.has("dt-d-swatch"))[0];
  if (!swatch || !swatch.listeners.click) {
    console.error("color picker button missing");
    process.exit(1);
  }
  swatch.listeners.click[0]();
  await new Promise((r) => setTimeout(r, 20));
  const picker = findAll(
    root,
    (e) => e.cls && e.cls.has("dt-d-color-picker"),
  )[0];
  const presets = findAll(picker, (e) => e.cls && e.cls.has("dt-d-preset"));
  if (
    presets.length !== 2 ||
    !presets.some(
      (e) => e.attrs["aria-label"] === "--brand-primary color preset",
    ) ||
    !presets.some(
      (e) => e.attrs["aria-label"] === "--brand-secondary color preset",
    ) ||
    presets.some(
      (e) => e.attrs["aria-label"] === "--brand-primary-alias color preset",
    )
  ) {
    console.error(
      "inspected page color presets should deduplicate equal values",
    );
    process.exit(1);
  }
  const primaryPreset = presets.find(
    (e) => e.attrs["aria-label"] === "--brand-primary color preset",
  );
  primaryPreset.focus();
  root.children[2].scrollTop = 42;
  primaryPreset.listeners.click[0]();
  await new Promise((r) => setTimeout(r, 30));
  const updatedPrimary = findAll(
    root,
    (e) => e.attrs && e.attrs["aria-label"] === "--brand-primary color preset",
  )[0];
  if (
    document.activeElement !== updatedPrimary ||
    root.children[2].scrollTop !== 42
  ) {
    console.error("color edit moved focus or scroll position");
    process.exit(1);
  }
  const colorWrite = calls
    .filter((c) => c[0] === "DOM.setAttributeValue")
    .pop();
  if (
    !colorWrite ||
    !colorWrite[1].value.includes("background-color: #d64933")
  ) {
    console.error("inspected page color variable did not apply its color");
    process.exit(1);
  }
  const pickers = findAll(root, (e) => e.cls && e.cls.has("dt-d-color-picker"));
  if (pickers[0].hidden) {
    console.error("picker closed after applying a preset");
    process.exit(1);
  }
  const updatedScope = findAll(
    root,
    (e) => e.cls && e.cls.has("dt-d-scope-options"),
  )[0];
  updatedScope.children[1].listeners.click[0]();
  const boostActionButton = findAll(
    root.children[3],
    (e) => e.cls && e.cls.has("primary"),
  )[0];
  if (
    !boostActionButton ||
    boostActionButton.textContent !== "Keep as Boost (1 change)"
  ) {
    console.error("Boost action should include the pending change count");
    process.exit(1);
  }
  const action = boostActionButton;
  action.focus();
  action.listeners.click[0]();
  await new Promise((r) => setTimeout(r, 20));
  const overlay = findAll(
    document.body,
    (e) => e.cls && e.cls.has("dt-modal"),
  )[0];
  const dialog =
    overlay && findAll(overlay, (e) => e.cls && e.cls.has("dt-d-dialog"))[0];
  if (
    !dialog ||
    dialog.attrs["aria-modal"] !== "true" ||
    !dialog.attrs["aria-labelledby"]
  ) {
    console.error("Boost review dialog is not accessible");
    process.exit(1);
  }
  const dialogButtons = findAll(
    dialog,
    (e) => e.tag === "button" && !e.disabled,
  );
  const firstDialogButton = dialogButtons[0];
  const lastDialogButton = dialogButtons[dialogButtons.length - 1];
  if (document.activeElement !== firstDialogButton) {
    console.error("dialog did not receive focus");
    process.exit(1);
  }
  lastDialogButton.focus();
  let trapped = false;
  overlay.listeners.keydown[0]({
    key: "Tab",
    shiftKey: false,
    stopPropagation() {},
    preventDefault() {
      trapped = true;
    },
  });
  if (!trapped || document.activeElement !== firstDialogButton) {
    console.error("dialog focus did not wrap");
    process.exit(1);
  }
  firstDialogButton.focus();
  trapped = false;
  overlay.listeners.keydown[0]({
    key: "Tab",
    shiftKey: true,
    stopPropagation() {},
    preventDefault() {
      trapped = true;
    },
  });
  if (!trapped || document.activeElement !== lastDialogButton) {
    console.error("reverse dialog focus did not wrap");
    process.exit(1);
  }
  const boostAction = findAll(
    dialog,
    (e) => e.tag === "button" && e.textContent === "Keep as Boost",
  )[0];
  if (!boostAction) {
    console.error("single-element Boost review missing");
    process.exit(1);
  }
  boostAction.listeners.click[0]();
  if (document.activeElement !== action) {
    console.error("dialog did not restore focus");
    process.exit(1);
  }
  const boost = posted.find((message) => message.t === "boost");
  if (
    !boost ||
    boost.rules.length !== 1 ||
    boost.rules[0].props[0][1] !== "#d64933"
  ) {
    console.error(
      "single-element scope did not save its selected styles as a Boost",
    );
    process.exit(1);
  }
  stubState.failNextStyleWrite = true;
  const hex = findAll(root, (e) => e.cls && e.cls.has("dt-d-hex"))[0];
  hex.value = "#123456";
  hex.listeners.change[0]();
  await new Promise((r) => setTimeout(r, 20));
  if (
    !root.textContent.includes(
      "Could not apply the change to the page: Error: mock write failure",
    )
  ) {
    console.error("page write failure was not announced");
    process.exit(1);
  }
  const lensEvent = cdp.handlers["Runtime.consoleAPICalled"];
  const inspectCallsBeforePageEvent = calls.filter(
    (c) => c[0] === "Overlay.setInspectMode",
  ).length;
  lensEvent({
    args: [{ value: "__poof_lens__" }, { value: "start" }],
  });
  if (
    calls.filter((c) => c[0] === "Overlay.setInspectMode").length !==
    inspectCallsBeforePageEvent
  ) {
    console.error("page-forged Lens messages must not enable inspection");
    process.exit(1);
  }
  ctx.Lens.setAiming(true);
  const aimMode = calls.filter((c) => c[0] === "Overlay.setInspectMode").pop();
  if (
    !aimMode ||
    aimMode[1].mode !== "searchForNode" ||
    aimMode[1].highlightConfig !== ctx.Elements.HIGHLIGHT
  ) {
    console.error(
      "Alt aim should use the same inspect mode and highlight as the picker",
    );
    process.exit(1);
  }
  const pageStopsBeforeAimRelease = calls.filter(
    (c) =>
      c[0] === "Runtime.evaluate" &&
      c[1].expression === "window.__poofLens&&window.__poofLens.stop()",
  ).length;
  ctx.Lens.setAiming(false);
  const pageStopsAfterAimRelease = calls.filter(
    (c) =>
      c[0] === "Runtime.evaluate" &&
      c[1].expression === "window.__poofLens&&window.__poofLens.stop()",
  ).length;
  if (pageStopsAfterAimRelease !== pageStopsBeforeAimRelease + 1) {
    console.error("trusted Alt release should stop page-side aiming listeners");
    process.exit(1);
  }
  ctx.Lens.setAiming(true);
  lensEvent({
    args: [{ value: "__poof_lens__" }, { value: "end" }],
  });
  const releasedAim = calls
    .filter((c) => c[0] === "Overlay.setInspectMode")
    .pop();
  if (!releasedAim || releasedAim[1].mode !== "none") {
    console.error("ending page aiming should release inspection mode");
    process.exit(1);
  }
  ctx.Lens.setAiming(true);
  pickerButton.listeners.click[0]();
  lensEvent({
    args: [{ value: "__poof_lens__" }, { value: "hover" }],
  });
  await new Promise((r) => setTimeout(r, 20));
  lensEvent({
    args: [{ value: "__poof_lens__" }, { value: "end" }],
  });
  ctx.Lens.setAiming(false);
  const stillPicking = calls
    .filter((c) => c[0] === "Overlay.setInspectMode")
    .pop();
  if (!stillPicking || stillPicking[1].mode !== "searchForNode") {
    console.error("ending Alt aim should not cancel the active element picker");
    process.exit(1);
  }
  pickerButton.listeners.click[0]();
  const stoppedPicking = calls
    .filter((c) => c[0] === "Overlay.setInspectMode")
    .pop();
  if (!stoppedPicking || stoppedPicking[1].mode !== "none") {
    console.error("the picker should exit inspect mode after Alt aim ends");
    process.exit(1);
  }
  console.log("smoke test passed");
  process.exit(0);
})().catch((e) => {
  console.error("SMOKE FAIL", e);
  process.exit(1);
});
