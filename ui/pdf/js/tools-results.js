/* The result card shown after a tool runs: download, open or start over. */
"use strict";

function showResults(wb, results) {
  const body = wb.root.querySelector(".wb-body");
  const card = el("div", "result");
  const badge = el("div", "result-badge");
  badge.append(ic("check", 28));
  card.append(
    badge,
    el(
      "h2",
      "",
      results.length === 1
        ? "Your file is ready"
        : `${results.length} files are ready`,
    ),
  );
  if (wb.summary) card.append(el("p", "muted", wb.summary));
  const list = el("div", "files");
  for (const r of results) {
    const row = el("div", "file");
    row.append(
      ic(/pdf/i.test(r.type || "application/pdf") ? "file" : "pic", 20),
    );
    const info = el("div", "file-info");
    info.append(
      el("strong", "", r.name),
      el("span", "muted", fmtBytes(r.bytes.length)),
    );
    row.append(
      info,
      btn(
        "Download",
        "download-2",
        () => saveBytes(r.bytes, r.name, r.type),
        "small",
      ),
    );
    if (!r.type || r.type === "application/pdf")
      row.append(
        btn(
          "Open",
          "folder-open",
          () => openInViewer(r.bytes, r.name),
          "small ghost",
        ),
      );
    list.append(row);
  }
  card.append(list);
  const actions = el("div", "result-actions");
  if (results.length > 1) {
    actions.append(
      btn(
        "Download all (.zip)",
        "download-2",
        () =>
          saveBytes(
            makeZip(results.map((r) => ({ name: r.name, bytes: r.bytes }))),
            baseName(results[0].name) + ".zip",
            "application/zip",
          ),
        "primary",
      ),
    );
  } else if (!results[0].type || results[0].type === "application/pdf") {
    actions.append(
      btn(
        "Download",
        "download-2",
        () => saveBytes(results[0].bytes, results[0].name),
        "primary",
      ),
    );
  }
  actions.append(
    btn(
      "Change options",
      "left",
      () => ((wb.summary = ""), wb.render()),
      "ghost",
    ),
    btn("Start over", null, () => openTool(wb.tool), "ghost"),
  );
  card.append(actions);
  body.replaceChildren(card);
}
