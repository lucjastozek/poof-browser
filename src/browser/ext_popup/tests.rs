use super::*;

const ID: &str = "abcdefghijklmnopabcdefghijklmnop";
const CONTENT: [f64; 4] = [300.0, 40.0, 900.0, 700.0];

#[test]
fn only_an_extensions_own_pages_are_popups() {
    assert!(is_extension_page(&format!(
        "chrome-extension://{ID}/popup.html"
    )));
    assert!(!is_extension_page(&format!(
        "https://{ID}.example/popup.html"
    )));
    assert!(!is_extension_page(
        "chrome-extension://not-an-id/popup.html"
    ));
    assert!(!is_extension_page("not a url"));
}

#[test]
fn a_popup_reports_its_size_and_nothing_else_counts() {
    assert_eq!(
        parse_popup_size(r#"{"t":"popup_size","w":310,"h":420}"#),
        Some([310.0, 420.0])
    );
    assert_eq!(parse_popup_size(r#"{"t":"other","w":310,"h":420}"#), None);
    assert_eq!(
        parse_popup_size(r#"{"t":"popup_size","w":0,"h":420}"#),
        None
    );
    assert_eq!(parse_popup_size("not json"), None);
}

#[test]
fn without_a_report_the_bubble_has_its_default_size() {
    let [_, _, w, h] = popup_box(CONTENT, 1000.0, None);
    assert_eq!((w, h), (POPUP_W, POPUP_H));
}

#[test]
fn the_bubble_takes_the_size_the_page_reports() {
    let [x, y, w, h] = popup_box(CONTENT, 1000.0, Some([310.0, 420.0]));
    assert_eq!((w, h), (310.0, 420.0));
    assert_eq!(x + w, 1000.0, "its right edge is still the button's");
    assert_eq!(
        y,
        40.0 + POPUP_MARGIN,
        "it starts below the toolbar, never over it"
    );
}

#[test]
fn a_reported_size_is_kept_within_limits() {
    let [_, _, w, h] = popup_box(CONTENT, 1000.0, Some([5.0, 5000.0]));
    assert_eq!((w, h), (POPUP_MIN_W, POPUP_MAX_H));
}

#[test]
fn the_bubble_stays_inside_the_page_area() {
    let [x, _, w, _] = popup_box(CONTENT, 310.0, None);
    assert!(x >= 300.0 + POPUP_MARGIN, "not pushed over the sidebar");
    let [x, _, w2, _] = popup_box(CONTENT, 2000.0, None);
    assert!(
        x + w2 <= 300.0 + 900.0 - POPUP_MARGIN,
        "not pushed past the window"
    );
    assert!(w > 0.0 && w2 > 0.0);
}

#[test]
fn a_tiny_window_still_gives_a_valid_box() {
    let [_, _, w, h] = popup_box([0.0, 0.0, 10.0, 10.0], 5.0, Some([400.0, 400.0]));
    assert!(w >= 1.0 && h >= 1.0);
}
