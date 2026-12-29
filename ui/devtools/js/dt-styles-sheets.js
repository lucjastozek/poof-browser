/* DevTools panel: the stylesheets the page has: where each was loaded from, and the source files an
   inline source map names. Pages are read only; nothing here is written back. */
"use strict";

const StyleSheets = (() => {
  const sheets = new Map();
  const mapSources = new Map();

  cdp.on("CSS.styleSheetAdded", ({ header }) =>
    sheets.set(header.styleSheetId, header),
  );
  cdp.on("CSS.styleSheetRemoved", ({ styleSheetId }) =>
    sheets.delete(styleSheetId),
  );

  /** The label of a rule's source: file and line, or where a rule comes from. */
  function sourceLabel(rule) {
    if (rule.origin === "user-agent") return "user agent stylesheet";
    const header = sheets.get(rule.style.styleSheetId);
    const name =
      header && header.sourceURL
        ? header.sourceURL.split("/").pop()
        : "<style>";
    const line = rule.style.range ? ":" + (rule.style.range.startLine + 1) : "";
    return name + line;
  }

  /** The source files an inline source map names (empty when the map is not inline). */
  function sheetSources(id) {
    if (mapSources.has(id)) return mapSources.get(id);
    let out = [];
    const url = (sheets.get(id) || {}).sourceMapURL || "";
    try {
      let json = "";
      const marker = ";base64,";
      if (url.startsWith("data:") && url.includes(marker)) {
        const bytes = Uint8Array.from(
          atob(url.slice(url.indexOf(marker) + marker.length)),
          (c) => c.charCodeAt(0),
        );
        json = new TextDecoder().decode(bytes);
      } else if (url.startsWith("data:") && url.includes(",")) {
        json = decodeURIComponent(url.slice(url.indexOf(",") + 1));
      }
      if (json) {
        const map = JSON.parse(json);
        const root = typeof map.sourceRoot === "string" ? map.sourceRoot : "";
        const list = Array.isArray(map.sources) ? map.sources : [];
        out = list
          .filter((x) => typeof x === "string" && x.length <= 400)
          .slice(0, 30)
          .map((x) => root + x);
      }
    } catch (error) {
      out = [];
    }
    mapSources.set(id, out);
    return out;
  }

  return {
    sourceLabel,
    sheetSources,
    url: (id) => (sheets.get(id) || {}).sourceURL || "",
    urls: () =>
      [...sheets.values()].map((header) => header.sourceURL).filter(Boolean),
  };
})();
