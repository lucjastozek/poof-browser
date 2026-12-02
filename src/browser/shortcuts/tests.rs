//! Tests for the shortcut table and key mapping.

use super::*;

fn none() -> HashMap<String, String> {
    HashMap::new()
}

#[test]
fn defaults_map_chords_to_commands() {
    let map = build_keymap(&none());
    assert_eq!(map.get("Ctrl+J"), Some(&"downloads"));
    assert_eq!(map.get("Ctrl+Shift+R"), Some(&"reload"));
    assert_eq!(map.get("J"), None);
}

#[test]
fn chords_are_normalized_and_validated() {
    assert_eq!(
        normalize_chord("shift+ctrl+t").as_deref(),
        Some("Ctrl+Shift+T")
    );
    assert_eq!(normalize_chord("F5").as_deref(), Some("F5"));
    assert_eq!(normalize_chord("T"), None); // plain letters would break typing
    assert_eq!(normalize_chord("Ctrl+C"), None); // reserved
    assert_eq!(normalize_chord("Ctrl+Nope"), None);
    assert_eq!(
        normalize_chord("Ctrl+Alt+Left").as_deref(),
        Some("Ctrl+Alt+Left")
    );
}

#[test]
fn assigning_a_taken_chord_moves_it() {
    let mut overrides = none();
    let result = assign(&mut overrides, "history", Some("Ctrl+J"));
    assert!(matches!(result, Assigned::Moved("Downloads")));
    let map = build_keymap(&overrides);
    assert_eq!(map.get("Ctrl+J"), Some(&"history"));
    assert!(!map.values().any(|c| *c == "downloads"));
}

#[test]
fn removing_and_restoring_a_shortcut() {
    let mut overrides = none();
    assign(&mut overrides, "print", Some(""));
    assert_eq!(build_keymap(&overrides).get("Ctrl+P"), None);
    assign(&mut overrides, "print", None);
    assert!(overrides.is_empty());
    assert_eq!(build_keymap(&overrides).get("Ctrl+P"), Some(&"print"));
}

#[test]
fn a_user_chord_beats_a_hidden_alias() {
    let mut overrides = none();
    assign(&mut overrides, "print", Some("Ctrl+Shift+R"));
    assert_eq!(build_keymap(&overrides).get("Ctrl+Shift+R"), Some(&"print"));
}

#[test]
fn ctrl_j_opens_downloads_and_plain_j_does_not() {
    apply_keymap(&none());
    assert_eq!(
        browser_shortcut(0x4A, true, false, false),
        Some("downloads")
    );
    assert_eq!(browser_shortcut(0x4A, false, false, false), None);
    assert_eq!(browser_shortcut(0x4A, true, false, true), None);
}
