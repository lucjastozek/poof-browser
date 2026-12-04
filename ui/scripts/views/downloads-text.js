/* ---------- downloads: the words and icons a download row uses ----------
   Pure functions of one download entry; the list and the toolbar button are in downloads.js. */
const DownloadText = (() => {
  const isLive = (d) => d.status === "active" || d.status === "paused";

  const FILE_ICONS = {
    images: "photo-album",
    video: "video",
    audio: "music",
    archives: "folder",
    documents: "document-2",
    spreadsheets: "file-spreadsheet",
    presentations: "document-2",
    code: "code",
    executables: "code",
    fonts: "document-2",
    ebooks: "document-2",
  };

  const FILE_EXTENSIONS = {
    pdf: "documents",
    png: "images",
    jpg: "images",
    jpeg: "images",
    gif: "images",
    webp: "images",
    avif: "images",
    svg: "images",
    bmp: "images",
    ico: "images",
    tif: "images",
    tiff: "images",
    heic: "images",
    heif: "images",
    raw: "images",
    psd: "images",
    ai: "images",
    eps: "images",
    xcf: "images",
    mp4: "video",
    m4v: "video",
    mkv: "video",
    mov: "video",
    avi: "video",
    webm: "video",
    wmv: "video",
    flv: "video",
    mpeg: "video",
    mpg: "video",
    "3gp": "video",
    ts: "video",
    mts: "video",
    mp3: "audio",
    wav: "audio",
    flac: "audio",
    aac: "audio",
    ogg: "audio",
    oga: "audio",
    opus: "audio",
    m4a: "audio",
    wma: "audio",
    aiff: "audio",
    mid: "audio",
    midi: "audio",
    zip: "archives",
    rar: "archives",
    "7z": "archives",
    tar: "archives",
    gz: "archives",
    bz2: "archives",
    xz: "archives",
    zst: "archives",
    tgz: "archives",
    tbz2: "archives",
    txz: "archives",
    lz: "archives",
    lz4: "archives",
    cab: "archives",
    iso: "archives",
    dmg: "archives",
    pkg: "archives",
    deb: "archives",
    rpm: "archives",
    doc: "documents",
    docx: "documents",
    odt: "documents",
    rtf: "documents",
    txt: "documents",
    text: "documents",
    md: "documents",
    markdown: "documents",
    pages: "documents",
    wps: "documents",
    xls: "spreadsheets",
    xlsx: "spreadsheets",
    xlsm: "spreadsheets",
    ods: "spreadsheets",
    csv: "spreadsheets",
    tsv: "spreadsheets",
    numbers: "spreadsheets",
    ppt: "presentations",
    pptx: "presentations",
    pps: "presentations",
    ppsx: "presentations",
    odp: "presentations",
    key: "presentations",
    js: "code",
    jsx: "code",
    ts: "code",
    tsx: "code",
    html: "code",
    htm: "code",
    css: "code",
    scss: "code",
    sass: "code",
    less: "code",
    json: "code",
    xml: "code",
    yaml: "code",
    yml: "code",
    toml: "code",
    ini: "code",
    py: "code",
    rs: "code",
    go: "code",
    java: "code",
    kt: "code",
    swift: "code",
    c: "code",
    h: "code",
    cpp: "code",
    hpp: "code",
    cs: "code",
    php: "code",
    rb: "code",
    lua: "code",
    sh: "code",
    bash: "code",
    ps1: "code",
    sql: "code",
    vue: "code",
    svelte: "code",
    astro: "code",
    wasm: "code",
    exe: "executables",
    msi: "executables",
    app: "executables",
    apk: "executables",
    aab: "executables",
    ipa: "executables",
    appx: "executables",
    msix: "executables",
    bat: "executables",
    cmd: "executables",
    com: "executables",
    ttf: "fonts",
    otf: "fonts",
    woff: "fonts",
    woff2: "fonts",
    eot: "fonts",
    epub: "ebooks",
    mobi: "ebooks",
    azw: "ebooks",
    azw3: "ebooks",
    djvu: "ebooks",
    cbz: "ebooks",
    cbr: "ebooks",
  };

  const FILE_ICON_CLASSES = {
    images: "image",
    video: "video",
    audio: "audio",
    archives: "archive",
    documents: "document",
    spreadsheets: "spreadsheet",
    presentations: "presentation",
    code: "code",
    executables: "executable",
    fonts: "font",
    ebooks: "ebook",
  };

  function fileIcon(name, wrapperClass = "d-ico", size = 22) {
    let filename = String(name || "");
    try {
      filename = decodeURIComponent(new URL(filename).pathname);
    } catch (e) {}
    const basename = filename.slice(
      Math.max(filename.lastIndexOf("/"), filename.lastIndexOf("\\")) + 1,
    );
    const dot = basename.lastIndexOf(".");
    const extension = dot > 0 ? basename.slice(dot + 1).toLowerCase() : "";
    const group = FILE_EXTENSIONS[extension];
    const colorClass = extension === "pdf" ? "pdf" : FILE_ICON_CLASSES[group];
    const box = el(
      "span",
      wrapperClass + (colorClass ? " d-ico-" + colorClass : ""),
    );
    box.append(ic(FILE_ICONS[group] || "file", size));
    return box;
  }

  const extBadge = (name) => fileIcon(name);

  function progressText(d) {
    const parts = [];
    parts.push(
      d.total > 0
        ? formatBytes(d.received) + " of " + formatBytes(d.total)
        : formatBytes(d.received) + " downloaded",
    );
    if (d.status === "paused") return "Paused · " + parts[0];
    if (d.speed > 0) {
      parts.push(formatBytes(d.speed) + "/s");
      if (d.total > 0)
        parts.push(formatTimeLeft((d.total - d.received) / d.speed));
    }
    return parts.filter(Boolean).join(" · ");
  }

  function metaText(d) {
    if (isLive(d)) return progressText(d);
    if (d.status === "completed") {
      if (d.missing) return "File moved or deleted";
      const from = /^https?:/i.test(d.url)
        ? hostOf(d.url)
        : d.url === "screenshot:"
          ? "Screenshot"
          : "";
      return [formatBytes(d.total || d.received), from]
        .filter(Boolean)
        .join(" · ");
    }
    return d.status === "cancelled" ? "Cancelled" : "Failed";
  }

  return { isLive, extBadge, fileIcon, metaText };
})();
