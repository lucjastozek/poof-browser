//! Auto Picture-in-Picture: pops a playing video out when the user leaves its tab or the browser.
//! `requestPictureInPicture()` needs a user gesture, which on Windows `gesture::eval_with_gesture`
//! supplies through the DevTools protocol.

use crate::gesture::eval_with_gesture;
use wry::WebView;

/// Injected into every page (main frame). Remembers which videos the user started or follows,
/// so autoplaying stories, feed previews and ads are never popped out, while the next episode
/// of a show the user is watching is.
const TRACK_JS: &str = include_str!("track.js");

/// The tracking script for one page. `seeded`: the user started a video in this tab before (kept across
/// restarts), so the page's first content video counts as theirs even when it starts without a press.
pub fn track_script(seeded: bool) -> String {
    TRACK_JS.replace("__SEEDED__", if seeded { "true" } else { "false" })
}

/// Pops the largest user-started, playing video out into a Picture-in-Picture window.
const ENTER_JS: &str = include_str!("enter.js");

/// Brings a popped-out video back into the page.
const EXIT_JS: &str = include_str!("exit.js");

/// Called when the visible tab stops being in front: a tab switch, or the browser going to another app.
pub fn on_leave(wv: &WebView) {
    eval_with_gesture(wv, ENTER_JS);
}

/// Called when the tab is in front again: bring the video back into the page.
pub fn on_enter(wv: &WebView) {
    let _ = wv.evaluate_script(EXIT_JS);
}
