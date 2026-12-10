//! Picture-in-picture. When you leave a tab whose video is playing, the video is shown in a small
//! window of its own, kept above other windows (`browser/pip_view.rs`), with the card's controls over
//! it. The page moves into that window and back again; it keeps playing.
//!
//! `track.js` runs in every page: it turns the page's own requests for picture-in-picture into requests
//! for the card, and closes a native window if one opens anyway.

use wry::WebView;

/// Injected into every page (main frame). Remembers which videos the user started or follows.
pub const TRACK_JS: &str = include_str!("track.js");

/// Shows the page's playing video as the whole picture of its card. Does nothing when no video qualifies.
const ENTER_JS: &str = concat!(include_str!("card-icons.js"), include_str!("enter.js"));

/// Puts the page back the way it was before its card was shown.
const EXIT_JS: &str = include_str!("exit.js");

/// The page's video fills the card (see `enter.js`), with the browser's accent for its seek bar.
pub fn enter(wv: &WebView, accent: &str) {
    let look = serde_json::json!({ "accent": accent }).to_string();
    let _ = wv.evaluate_script(&format!("window.__poofPipLook = {look};\n{ENTER_JS}"));
}

/// The page leaves its card: its own look comes back (see `exit.js`).
pub fn exit(wv: &WebView) {
    let _ = wv.evaluate_script(EXIT_JS);
}
