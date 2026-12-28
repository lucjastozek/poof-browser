//! Space icon and colour from Arc's appearance settings, mapped to poof's own values.

use serde_json::Value;

const DEFAULT_COLOR: &str = "#6dc5e2";
const DEFAULT_ICON: &str = "house";
const SEARCH_DEPTH_MAX: usize = 8;
/// How deep the icon search looks; icons sit shallower than colours.
const ICON_SEARCH_DEPTH_MAX: usize = 4;

/// Maps Arc's emoji or symbol name to one of poof's built-in space icons.
pub(super) fn icon_for(icon_type: &Value) -> String {
    let Some(raw) = find_any_string(icon_type, 0) else {
        return DEFAULT_ICON.into();
    };
    let key = raw.trim().trim_end_matches('\u{fe0f}').to_lowercase();
    ICONS
        .iter()
        .find(|(from, _)| *from == key)
        .map(|(_, to)| to.to_string())
        .unwrap_or_else(|| DEFAULT_ICON.into())
}

fn find_any_string(value: &Value, depth: usize) -> Option<String> {
    if depth > ICON_SEARCH_DEPTH_MAX {
        return None;
    }
    match value {
        Value::String(s) => Some(s.clone()),
        Value::Object(map) => map.values().find_map(|v| find_any_string(v, depth + 1)),
        _ => None,
    }
}

/// Common Arc space icons (emoji, and SF Symbol names for its symbol picker).
const ICONS: &[(&str, &str)] = &[
    ("🏠", "house"),
    ("🏡", "house"),
    ("💼", "briefcase"),
    ("📚", "book-2"),
    ("📖", "book-2"),
    ("🎵", "music"),
    ("🎶", "music"),
    ("🎧", "headphone"),
    ("🎮", "game-1"),
    ("🚀", "rocket"),
    ("⭐", "star"),
    ("🌟", "star"),
    ("❤", "heart"),
    ("💖", "heart"),
    ("🔥", "fire"),
    ("🌍", "earth"),
    ("🌎", "earth"),
    ("🌏", "earth"),
    ("💻", "laptop"),
    ("🖥", "computer"),
    ("🛒", "shopping-cart-1"),
    ("💰", "currency-dollar"),
    ("💵", "currency-dollar"),
    ("📷", "camera"),
    ("🎬", "film"),
    ("✉", "mail"),
    ("📧", "mail"),
    ("🔒", "lock"),
    ("🎨", "palette"),
    ("🧪", "flask"),
    ("🌱", "leaf"),
    ("🌿", "leaf"),
    ("☀", "sun"),
    ("🌙", "moon"),
    ("🚗", "car"),
    ("🐱", "cat"),
    ("🐶", "dog"),
    ("🎓", "school"),
    ("🏦", "bank"),
    ("🛠", "tool"),
    ("🔧", "tool"),
    ("star", "star"),
    ("star.fill", "star"),
    ("heart", "heart"),
    ("heart.fill", "heart"),
    ("house", "house"),
    ("house.fill", "house"),
    ("bolt", "flash"),
    ("bolt.fill", "flash"),
    ("book", "book-2"),
    ("book.fill", "book-2"),
    ("gamecontroller", "game-1"),
    ("music.note", "music"),
    ("camera", "camera"),
    ("briefcase", "briefcase"),
    ("cart", "shopping-cart-1"),
    ("flame", "fire"),
    ("globe", "globe"),
    ("leaf", "leaf"),
    ("lock", "lock"),
    ("moon", "moon"),
    ("sun.max", "sun"),
    ("paintpalette", "palette"),
    ("terminal", "terminal"),
    ("hammer", "tool"),
];

/// The space's accent color as `#rrggbb`. Arc keeps it as 0..1 red/green/blue floats inside
/// `windowTheme`, preferring the palette's mid tone.
pub(super) fn color_for(custom_info: &Value) -> String {
    let theme = &custom_info["windowTheme"];
    let mid = &theme["primaryColorPalette"]["midTone"];
    rgb_of(mid)
        .or_else(|| find_rgb(theme, 0))
        .map(|(r, g, b)| format!("#{:02x}{:02x}{:02x}", channel(r), channel(g), channel(b)))
        .unwrap_or_else(|| DEFAULT_COLOR.into())
}

fn channel(fraction: f64) -> u8 {
    (fraction.clamp(0.0, 1.0) * 255.0).round() as u8
}

fn rgb_of(value: &Value) -> Option<(f64, f64, f64)> {
    Some((
        value["red"].as_f64()?,
        value["green"].as_f64()?,
        value["blue"].as_f64()?,
    ))
}

fn find_rgb(value: &Value, depth: usize) -> Option<(f64, f64, f64)> {
    if depth > SEARCH_DEPTH_MAX {
        return None;
    }
    match value {
        Value::Object(map) => {
            rgb_of(value).or_else(|| map.values().find_map(|v| find_rgb(v, depth + 1)))
        }
        _ => None,
    }
}
