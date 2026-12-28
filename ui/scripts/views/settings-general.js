/* settings: the General tab (browsing, schedules, default browser and updates). Loaded after
   settings.js, which has the shared rows. */

/* A search engine's logo, from the brand set the welcome tour uses. */
function brandLogo(id) {
  const img = el("img", "opt-logo");
  if (BRAND_LOGOS[id]) img.src = BRAND_LOGOS[id];
  img.alt = "";
  img.width = 22;
  img.height = 22;
  return img;
}

/* The search engine for text typed in the address bar: a grid of the engines' logos. */
function searchEngineRow() {
  const engines = (S.search_engines || []).map(({ id, name }) => ({
    value: id,
    title: name,
    preview: brandLogo(id),
  }));
  const grid = optionCards(
    engines,
    S.search_engine,
    (id) => {
      S.search_engine = id;
      send({ cmd: "set_search_engine", id });
    },
    "Search engine",
    true,
  );
  return settingRow(
    "Search engine",
    "Used when you type something that is not an address",
    grid,
    true,
  );
}

function generalPanel() {
  const toggle = (key, cmd, label, hint, after) =>
    switchRow(label, hint, S[key], (on) => {
      S[key] = on;
      send({ cmd, on });
      if (after) after(on);
    });
  return [
    field(
      "Browsing",
      searchEngineRow(),
      toggle(
        "auto_pip",
        "set_auto_pip",
        "Picture in picture",
        "Pop out a playing video when you leave its tab",
      ),
      toggle(
        "restore_tabs",
        "set_restore_tabs",
        "Restore tabs on startup",
        "Reopen the tabs you had open when you last closed poof",
      ),
    ),
    scheduleField(),
    defaultBrowserSettingsField(),
    updateStatusField(),
    field(
      "Experimental",
      toggle(
        "mini_window",
        "set_mini_window",
        "Mini window",
        "Open links from other apps in a small window, and add a quick search window to the command bar",
      ),
      toggle(
        "peek_links",
        "set_peek_links",
        "Peek links",
        "Alt+click a link to preview it over the page",
      ),
    ),
    field(
      "Welcome",
      settingRow(
        "Welcome tour",
        "Walk through the basics again",
        btn("sm", "Start tour", () => openView("welcome")),
      ),
    ),
    field(
      "Feedback",
      switchRow(
        "Sound",
        "A very quiet tick when you drop a tab onto Pinned",
        S.feedback_sound,
        (on) => {
          S.feedback_sound = on;
          send({ cmd: "set_feedback", sound: on });
          if (on) window.__feedback();
        },
      ),
    ),
  ];
}

const MAX_SCHEDULE_RULES = 20;

/* A time input for one end of a schedule rule; a cleared value keeps the old time. */
function scheduleTime(value, label, set) {
  const i = el("input", "inp sched-time");
  i.type = "time";
  i.value = value;
  i.setAttribute("aria-label", label);
  i.onchange = () => {
    if (i.value) set(i.value);
    else i.value = value;
  };
  return i;
}

/* One rule: "At [start] to [end] open [space]", and a button that removes it. */
function scheduleRow(rule, commit, remove) {
  const sel = el("select", "engine-select");
  sel.setAttribute("aria-label", "Space to open");
  (S.spaces || []).forEach((sp) => {
    const o = el("option", null, sp.name);
    o.value = sp.id;
    sel.append(o);
  });
  sel.value = rule.space;
  sel.onchange = () => {
    rule.space = sel.value;
    commit();
  };
  const row = el("div", "sched-row");
  row.append(
    el("span", "sched-word", "At"),
    scheduleTime(rule.start, "Start time", (v) => {
      rule.start = v;
      commit();
    }),
    el("span", "sched-word", "to"),
    scheduleTime(rule.end, "End time", (v) => {
      rule.end = v;
      commit();
    }),
    el("span", "sched-word", "open"),
    sel,
    ib("close", "Remove schedule", remove),
  );
  return row;
}

/* "At [time range], open [space]": checked once, when poof opens. */
function scheduleField() {
  const rules = (S.schedules || []).map((r) => ({ ...r }));
  const list = el("div", "sched-list");
  const commit = () => {
    S.schedules = rules.map((r) => ({ ...r }));
    send({ cmd: "set_schedules", rules });
  };
  const add = el("button", "btn sm", "Add a schedule");
  add.type = "button";
  const syncAdd = () => {
    const none = !(S.spaces || []).length;
    const full = rules.length >= MAX_SCHEDULE_RULES;
    add.disabled = none || full;
    add.title = none
      ? "Create a space first"
      : full
        ? "You can have up to " + MAX_SCHEDULE_RULES + " schedules"
        : "";
  };
  const paint = () => {
    list.replaceChildren(
      ...rules.map((r, i) =>
        scheduleRow(r, commit, () => {
          rules.splice(i, 1);
          commit();
          paint();
        }),
      ),
    );
    syncAdd();
  };
  add.onclick = () => {
    if (add.disabled) return;
    rules.push({ start: "09:00", end: "17:00", space: S.current });
    commit();
    paint();
  };
  paint();
  return field(
    "Space schedule",
    el(
      "p",
      "note intro",
      "When you open poof during a time range, it opens that space instead of the last one. The first matching rule wins.",
    ),
    list,
    actions(add),
  );
}
