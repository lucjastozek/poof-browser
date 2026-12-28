/* settings > Developer: the editor, the Dev space and the project folder. Site overrides are in
   dev-site-overrides.js. */
function devSettingsFields() {
  return [
    field(
      "Editor",
      settingRow(
        "Open files in",
        "Alt+click a source link in Developer tools (a stack trace or the Sources panel) to open it there",
        editorControl(),
      ),
      settingRow(
        "Project folder",
        "Where your source files live",
        projectInput(),
      ),
      projectReload(),
    ),
    field("Dev space", ...devSpaceRows()),
    field("Site overrides", ...siteOverrideRows()),
  ];
}

const saveProject = (change) => {
  Object.assign(S, change);
  send({
    cmd: "set_dev_project",
    folder: S.project_folder || "",
    reload: !!S.dev_reload,
    editor: S.editor || "vscode",
  });
};

function editorControl() {
  return segmented(
    [
      ["vscode", "VS Code"],
      ["cursor", "Cursor"],
    ],
    S.editor || "vscode",
    (k) => saveProject({ editor: k }),
    "Editor",
  );
}

function projectInput() {
  const input = el("input", "inp");
  input.type = "text";
  input.placeholder = "C:\\code\\my-app";
  input.value = S.project_folder || "";
  input.setAttribute("aria-label", "Project folder");
  input.onchange = () => saveProject({ project_folder: input.value.trim() });
  return input;
}

function projectReload() {
  return switchRow(
    "Reload Dev tabs on file changes",
    "Watches the project folder; off by default",
    S.dev_reload,
    (on) => saveProject({ dev_reload: on }),
  );
}

/* Choose any space as the Dev space, or let poof create one for the servers it finds. */
function devSpaceRows() {
  const select = el("select", "engine-select");
  select.setAttribute("aria-label", "Dev space");
  const none = el("option", null, "None");
  none.value = "";
  select.append(none);
  (S.spaces || []).forEach((sp) => {
    const o = el("option", null, sp.name);
    o.value = sp.id;
    select.append(o);
  });
  const exists =
    S.dev_space && (S.spaces || []).some((x) => x.id === S.dev_space);
  select.value = exists ? S.dev_space : "";
  select.onchange = () => {
    S.dev_space = select.value || null;
    send({ cmd: "set_dev_space", id: select.value || null });
    if (window.__reshowSettings) window.__reshowSettings();
  };
  const rows = [
    settingRow(
      "Space for development",
      "Its local tabs reload when project files change. poof also offers it when it finds a local server (ports 3000, 5173, 8080 and a few more)",
      select,
    ),
  ];
  if (!exists) {
    const create = el("button", "btn sm", "Create a Dev space");
    create.type = "button";
    create.onclick = () => {
      send({ cmd: "create_dev_space" });
      create.disabled = true;
    };
    rows.push(
      settingRow(
        "New Dev space",
        "A space with a tab for each running server",
        create,
      ),
    );
  }
  return rows;
}
