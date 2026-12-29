//! What an unpacked extension says about itself: name, icon, pages and permissions.

use super::store::is_extension_id;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::{fs, path::Path};

const ICON_BYTES_MAX: usize = 300_000;

#[derive(Serialize)]
pub struct ExtInfo {
    pub dir: String,
    pub name: String,
    pub version: String,
    pub icon: Option<String>,
    pub description: String,
    /// `permissions` and `host_permissions` from the manifest, as written there.
    pub permissions: Vec<String>,
    /// The options page, as a chrome-extension:// address. Only for Web Store installs, whose
    /// folder name is the extension's ID.
    pub options_url: Option<String>,
    /// The toolbar popup page, as a chrome-extension:// address (same rule).
    pub popup_url: Option<String>,
}

fn read_json(p: &Path) -> Option<Value> {
    let s = fs::read_to_string(p).ok()?;
    serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()
}

/// Resolves "__MSG_appName__" style names through _locales.
fn localized(dir: &Path, m: &Value, s: &str) -> String {
    let Some(key) = s.strip_prefix("__MSG_").and_then(|x| x.strip_suffix("__")) else {
        return s.to_string();
    };
    let default_locale = m["default_locale"].as_str().unwrap_or("en");
    for locale in [default_locale, "en"] {
        let messages = read_json(&dir.join("_locales").join(locale).join("messages.json"));
        let found = messages
            .as_ref()
            .and_then(Value::as_object)
            .and_then(|obj| {
                obj.iter().find_map(|(name, entry)| {
                    let matches = name.eq_ignore_ascii_case(key);
                    matches.then(|| entry["message"].as_str()).flatten()
                })
            });
        if let Some(msg) = found {
            return msg.to_string();
        }
    }
    s.to_string()
}

/// The largest icon in the manifest, as a data URL, when it is small enough.
fn icon_data_url(dir: &Path, m: &Value) -> Option<String> {
    let (_, rel) = m["icons"]
        .as_object()?
        .iter()
        .filter_map(|(size, v)| Some((size.parse::<u32>().ok()?, v.as_str()?)))
        .max_by_key(|(size, _)| *size)?;
    let path = dir.join(rel.trim_start_matches('/'));
    let bytes = fs::read(&path).ok().filter(|b| b.len() < ICON_BYTES_MAX)?;
    let mime = if rel.ends_with(".svg") {
        "image/svg+xml"
    } else {
        "image/png"
    };
    Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

/// The address of a page inside the extension. Only Web Store folders (named by their ID) have one.
fn store_page_url(folder: &str, rel: Option<&str>) -> Option<String> {
    if !is_extension_id(folder) {
        return None;
    }
    rel.map(|r| format!("chrome-extension://{folder}/{}", r.trim_start_matches('/')))
}

fn options_page(m: &Value) -> Option<&str> {
    m["options_ui"]["page"]
        .as_str()
        .or(m["options_page"].as_str())
}

fn popup_page(m: &Value) -> Option<&str> {
    m["action"]["default_popup"]
        .as_str()
        .or(m["browser_action"]["default_popup"].as_str())
        .or(m["page_action"]["default_popup"].as_str())
}

fn permissions_of(m: &Value) -> Vec<String> {
    ["permissions", "host_permissions"]
        .iter()
        .flat_map(|k| m[*k].as_array().cloned().unwrap_or_default())
        .filter_map(|p| p.as_str().map(str::to_string))
        .collect()
}

pub fn info_for(dir: &Path, folder: &str) -> ExtInfo {
    let m = read_json(&dir.join("manifest.json")).unwrap_or(Value::Null);
    ExtInfo {
        dir: folder.to_string(),
        name: localized(dir, &m, m["name"].as_str().unwrap_or(folder)),
        version: m["version"].as_str().unwrap_or("").to_string(),
        icon: icon_data_url(dir, &m),
        description: localized(dir, &m, m["description"].as_str().unwrap_or("")),
        permissions: permissions_of(&m),
        options_url: store_page_url(folder, options_page(&m)),
        popup_url: store_page_url(folder, popup_page(&m)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh extension folder holding the given `_locales/<locale>/messages.json` files.
    fn ext_with_locales(name: &str, locales: &[(&str, &str)]) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("poof-manifest-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        for (locale, json) in locales {
            let sub = dir.join("_locales").join(locale);
            fs::create_dir_all(&sub).unwrap();
            fs::write(sub.join("messages.json"), json).unwrap();
        }
        dir
    }

    #[test]
    fn localized_reads_the_message_case_insensitively() {
        let dir = ext_with_locales("case", &[("en", r#"{"AppName": {"message": "Hello"}}"#)]);
        let m = serde_json::json!({});
        assert_eq!(localized(&dir, &m, "__MSG_appname__"), "Hello");
        assert_eq!(localized(&dir, &m, "Plain name"), "Plain name");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn localized_skips_a_duplicate_key_without_a_string_message() {
        let json = r#"{"app": {"description": "no message"}, "APP": {"message": "Real"}}"#;
        let dir = ext_with_locales("dupe", &[("en", json)]);
        assert_eq!(
            localized(&dir, &serde_json::json!({}), "__MSG_app__"),
            "Real"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn localized_falls_back_to_english_when_the_default_locale_lacks_the_key() {
        let dir = ext_with_locales(
            "fallback",
            &[
                ("fr", r#"{}"#),
                ("en", r#"{"app": {"message": "English"}}"#),
            ],
        );
        let m = serde_json::json!({ "default_locale": "fr" });
        assert_eq!(localized(&dir, &m, "__MSG_app__"), "English");
        let _ = fs::remove_dir_all(&dir);
    }
}
