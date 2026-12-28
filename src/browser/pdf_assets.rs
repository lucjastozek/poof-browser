//! The viewer's files, compiled into the binary and served by the `poofpdf` protocol. The paths are
//! the URLs the viewer page asks for.

pub(super) struct Asset {
    pub(super) path: &'static str,
    pub(super) mime: &'static str,
    pub(super) body: &'static [u8],
}

const HTML: &str = "text/html; charset=utf-8";
const JS: &str = "text/javascript; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";
const BIN: &str = "application/octet-stream";

macro_rules! asset {
    ($path:literal, $mime:expr, $file:literal) => {
        Asset {
            path: $path,
            mime: $mime,
            body: include_bytes!(concat!("../../ui/", $file)),
        }
    };
}

/// Everything the viewer page loads. New viewer files must be listed here and in `ui/pdf/index.html`.
pub(super) const ASSETS: &[Asset] = &[
    asset!("/index.html", HTML, "pdf/index.html"),
    asset!("/theme.css", CSS, "styles/foundation/theme.css"),
    asset!("/pdf.css", CSS, "pdf/pdf.css"),
    asset!("/pdf-viewer.css", CSS, "pdf/pdf-viewer.css"),
    asset!("/pdf-overlays.css", CSS, "pdf/pdf-overlays.css"),
    asset!("/pdf-print.css", CSS, "pdf/pdf-print.css"),
    asset!("/pdf-forms.css", CSS, "pdf/pdf-forms.css"),
    asset!("/pdf-redact.css", CSS, "pdf/pdf-redact.css"),
    asset!("/tools.css", CSS, "pdf/tools.css"),
    asset!("/tools-pages.css", CSS, "pdf/tools-pages.css"),
    asset!("/vendor/pdf.min.js", JS, "pdf/vendor/pdf.min.js"),
    asset!(
        "/vendor/pdf.worker.min.js",
        JS,
        "pdf/vendor/pdf.worker.min.js"
    ),
    asset!("/vendor/pdf-lib.min.js", JS, "pdf/vendor/pdf-lib.min.js"),
    // Generated from the `@mingcute/svg` npm package by `tools/icons.rs`.
    Asset {
        path: "/js/icons.js",
        mime: JS,
        body: include_bytes!(concat!(env!("OUT_DIR"), "/pdf-icons.js")),
    },
    asset!("/js/core.js", JS, "pdf/js/core.js"),
    asset!("/js/zip.js", JS, "pdf/js/zip.js"),
    asset!("/js/geom.js", JS, "pdf/js/geom.js"),
    asset!("/js/viewer.js", JS, "pdf/js/viewer.js"),
    asset!("/js/viewer-render.js", JS, "pdf/js/viewer-render.js"),
    asset!("/js/viewer-panels.js", JS, "pdf/js/viewer-panels.js"),
    asset!("/js/viewer-outline.js", JS, "pdf/js/viewer-outline.js"),
    asset!("/js/viewer-document.js", JS, "pdf/js/viewer-document.js"),
    asset!("/js/viewer-memory.js", JS, "pdf/js/viewer-memory.js"),
    asset!("/js/viewer-search.js", JS, "pdf/js/viewer-search.js"),
    asset!("/js/annotate.js", JS, "pdf/js/annotate.js"),
    asset!("/js/annotate-draw.js", JS, "pdf/js/annotate-draw.js"),
    asset!("/js/annotate-pointer.js", JS, "pdf/js/annotate-pointer.js"),
    asset!("/js/annotate-text.js", JS, "pdf/js/annotate-text.js"),
    asset!("/js/annotate-images.js", JS, "pdf/js/annotate-images.js"),
    asset!("/js/annotate-bar.js", JS, "pdf/js/annotate-bar.js"),
    asset!("/js/annotate-toolbar.js", JS, "pdf/js/annotate-toolbar.js"),
    asset!("/js/annotate-export.js", JS, "pdf/js/annotate-export.js"),
    asset!("/js/forms.js", JS, "pdf/js/forms.js"),
    asset!("/js/forms-bar.js", JS, "pdf/js/forms-bar.js"),
    asset!("/js/redact.js", JS, "pdf/js/redact.js"),
    asset!("/js/redact-find.js", JS, "pdf/js/redact-find.js"),
    asset!("/js/ocr.js", JS, "pdf/js/ocr.js"),
    // Text recognition (Tesseract, English), loaded only when OCR is used.
    asset!(
        "/vendor/ocr/tesseract.min.js",
        JS,
        "pdf/vendor/ocr/tesseract.min.js"
    ),
    asset!(
        "/vendor/ocr/worker.min.js",
        JS,
        "pdf/vendor/ocr/worker.min.js"
    ),
    asset!(
        "/vendor/ocr/tesseract-core-simd-lstm.wasm.js",
        JS,
        "pdf/vendor/ocr/tesseract-core-simd-lstm.wasm.js"
    ),
    asset!(
        "/vendor/ocr/eng.traineddata.gz",
        BIN,
        "pdf/vendor/ocr/eng.traineddata.gz"
    ),
    asset!("/js/sign.js", JS, "pdf/js/sign.js"),
    asset!("/js/tools-ui.js", JS, "pdf/js/tools-ui.js"),
    asset!("/js/tools-results.js", JS, "pdf/js/tools-results.js"),
    asset!("/js/pagegrid.js", JS, "pdf/js/pagegrid.js"),
    asset!("/js/pagetray.js", JS, "pdf/js/pagetray.js"),
    asset!("/js/tools-pages.js", JS, "pdf/js/tools-pages.js"),
    asset!("/js/tools-page-grid.js", JS, "pdf/js/tools-page-grid.js"),
    asset!("/js/tools-convert.js", JS, "pdf/js/tools-convert.js"),
    asset!("/js/tools-edit.js", JS, "pdf/js/tools-edit.js"),
    asset!("/js/tools-watermark.js", JS, "pdf/js/tools-watermark.js"),
    asset!("/js/tools-crop.js", JS, "pdf/js/tools-crop.js"),
    asset!("/js/tools-optimize.js", JS, "pdf/js/tools-optimize.js"),
    asset!("/js/app.js", JS, "pdf/js/app.js"),
    asset!("/js/app-bar.js", JS, "pdf/js/app-bar.js"),
];
