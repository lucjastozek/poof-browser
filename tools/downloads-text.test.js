// Run: node tools/downloads-text.test.js (shared file-type icons used by downloads and file tabs)
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const ctx = {
  URL,
  decodeURIComponent,
  el: (tag, className) => ({
    tag,
    className,
    children: [],
    append(...children) {
      this.children.push(...children);
    },
  }),
  ic: (name, size) => ({ name, size }),
};
vm.createContext(ctx);
vm.runInContext(
  fs.readFileSync(
    path.join(__dirname, "../ui/scripts/views/downloads-text.js"),
    "utf8",
  ) + "\nthis.downloadText = DownloadText;",
  ctx,
);

function check(name, icon, className, wrapper) {
  const result = ctx.downloadText.fileIcon(name, "ico file-icon", 16);
  if (result.className !== wrapper + className)
    throw new Error(`${name}: unexpected class ${result.className}`);
  if (result.children[0].name !== icon || result.children[0].size !== 16)
    throw new Error(`${name}: unexpected icon`);
}

check(
  "https://example.test/report.PDF?download=1",
  "document-2",
  " d-ico-pdf",
  "ico file-icon",
);
check("C:\\docs\\photo.png", "photo-album", " d-ico-image", "ico file-icon");
check("unknown.filetype", "file", "", "ico file-icon");
