/* Page tools that work on the thumbnail grid: remove, extract, organize and rotate. */
"use strict";

function selectTool({ id, name, desc, icon, tone, action, hint }) {
  defineTool({
    id,
    name,
    desc,
    icon,
    group: "Organize",
    accept: "pdf",
    action,
    working: "Working…",
    ready: (wb) => !!wb.grid && wb.grid.selected.size > 0,
    main(wb, main) {
      wb.grid?.destroy();
      wb.grid = pageGrid(wb, main, {
        mode: "select",
        tone,
        onChange: (g) => {
          wb.opt.text.value = indicesToText(g.selected);
          wb.updateAction();
        },
      });
    },
    options(wb, side) {
      const o = wb.opt;
      o.text = el("input", "field");
      o.text.placeholder = "e.g. 1-3, 5, 8-";
      o.text.oninput = () => {
        try {
          wb.grid.setSelection(
            new Set(rangeIndices(parseRanges(o.text.value, wb.files[0].pages))),
          );
          o.text.classList.remove("bad");
        } catch (_) {
          o.text.classList.add("bad");
        }
        if (!o.text.value.trim()) wb.grid.setSelection(new Set());
        wb.updateAction();
      };
      side.append(el("p", "muted", hint), optionRow("Pages", o.text));
      if (id === "extract") {
        o.separate = checkControl("Save each page as its own file", false);
        side.append(o.separate);
      }
    },
    async run(wb) {
      const [f] = wb.files;
      const chosen = [...wb.grid.selected].sort((a, b) => a - b);
      const keep =
        tone === "remove"
          ? [...Array(f.pages).keys()].filter((i) => !wb.grid.selected.has(i))
          : chosen;
      if (!keep.length) throw new UserError("That would remove every page.");
      const { lib } = await openLib(f.bytes, f.name, f.password);
      const base = baseName(f.name);
      if (wb.opt.separate?.input.checked) {
        const files = [];
        for (const i of keep)
          files.push(
            await pdfResult(
              await subsetDocument(lib, [i]),
              `${base}-page-${i + 1}.pdf`,
            ),
          );
        return files;
      }
      return [
        await pdfResult(
          await subsetDocument(lib, keep),
          `${base}-${tone === "remove" ? "edited" : "extract"}.pdf`,
        ),
      ];
    },
  });
}
selectTool({
  id: "remove",
  name: "Remove pages",
  desc: "Delete the pages you don’t need.",
  icon: "delete-2",
  tone: "remove",
  action: "Remove pages",
  hint: "Click the pages to delete, or type their numbers.",
});
selectTool({
  id: "extract",
  name: "Extract pages",
  desc: "Keep only the pages you choose.",
  icon: "file-export",
  tone: "keep",
  action: "Extract pages",
  hint: "Click the pages to keep, or type their numbers.",
});

function organizeTool({ id, name, desc, icon, action, suffix, hint }) {
  defineTool({
    id,
    name,
    desc,
    icon,
    group: id === "rotate" ? "Edit" : "Organize",
    accept: "pdf",
    action,
    working: "Working…",
    main(wb, main) {
      wb.grid?.destroy();
      wb.grid = pageGrid(wb, main, { mode: "organize" });
      // Where pages from another PDF wait to be dragged in (organize only).
      wb.trayHost = el("div", "ptray-host");
      main.append(wb.trayHost);
    },
    options(wb, side) {
      const row = el("div", "btn-row");
      row.append(
        btn(
          "Rotate all",
          "anticlockwise",
          () => wb.grid.rotateAll(-90),
          "small",
        ),
        btn("Rotate all", "clockwise", () => wb.grid.rotateAll(90), "small"),
      );
      side.append(el("p", "muted", hint), row);
      if (id === "organize") {
        side.append(
          btn("Add blank page", "file-new", () => wb.grid.addBlank(), "small"),
          btn(
            "Pages from another PDF…",
            "file-export",
            async () => {
              const [pick] = await pickFiles("application/pdf,.pdf", false);
              if (!pick) return;
              let other;
              try {
                other = await describeFile(pick);
              } catch (e) {
                return toast(`Couldn’t read ${pick.name}.`, 5000);
              }
              wb.trayHost.replaceChildren();
              pageTray(wb.trayHost, other, (list) =>
                wb.grid.insertItems(list, null),
              );
              toast("Drag its pages into the grid, or use Add.", 5000);
            },
            "small",
          ),
        );
      }
      side.append(btn("Reset", null, () => wb.render(), "small ghost"));
    },
    async run(wb) {
      const [f] = wb.files;
      const { lib } = await openLib(f.bytes, f.name, f.password);
      const items = wb.grid.items.filter((i) => !i.del);
      if (!items.length)
        throw new UserError("Every page is marked for deletion.");
      const out = await PDFDocument.create();
      const real = items.filter((i) => i.src >= 0);
      // Pages can come from several files; each file is opened once.
      const libs = new Map([[f, lib]]);
      const byItem = new Map();
      for (const file of new Set(real.map((i) => i.file || f))) {
        if (!libs.has(file))
          libs.set(
            file,
            (await openLib(file.bytes, file.name, file.password)).lib,
          );
        const mine = real.filter((i) => (i.file || f) === file);
        const copies = await out.copyPages(
          libs.get(file),
          mine.map((i) => i.src),
        );
        mine.forEach((item, k) => byItem.set(item, copies[k]));
      }
      let size = [595.28, 841.89];
      for (const item of items) {
        let page = byItem.get(item);
        if (page) {
          page.setRotation(
            degrees((page.getRotation().angle + item.rot + 360) % 360),
          );
          size = [page.getWidth(), page.getHeight()];
          out.addPage(page);
        } else out.addPage(size);
      }
      return [await pdfResult(out, `${baseName(f.name)}-${suffix}.pdf`)];
    },
  });
}
organizeTool({
  id: "organize",
  name: "Organize pages",
  desc: "Reorder, rotate, duplicate or delete pages, and add blank ones.",
  icon: "copy-3",
  action: "Save PDF",
  suffix: "organized",
  hint: "Drag pages to reorder them. Hover a page for its tools.",
});
organizeTool({
  id: "rotate",
  name: "Rotate PDF",
  desc: "Turn every page, or only some, by 90° steps.",
  icon: "clockwise",
  action: "Save rotated PDF",
  suffix: "rotated",
  hint: "Rotate all pages at once, or hover a page to turn just that one.",
});
