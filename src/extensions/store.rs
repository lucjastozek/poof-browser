//! Chrome Web Store support: download a CRX by extension ID, unpack it into
//! `<data>/extensions/<id>/`, and list / remove installed extensions.
//! (Loading into WebView2 happens in extensions/mod.rs.)
use anyhow::{anyhow, bail, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::{
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    time::Duration,
};

/// Installed automatically on first run: AdBlocker Ultimate.
pub const PREINSTALL: &[&str] = &["ohahllgiabjaoigichmmfljhkcfikeof"];
/// What the browser presents itself as. WebView2's default string also says "Edg/", which the
/// Chrome Web Store reads as Edge and answers with Edge prompts.
pub const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

/// Largest CRX download accepted.
const MAX_CRX_BYTES: u64 = 120 * 1024 * 1024;
/// Largest total unpacked size accepted (guards against zip bombs).
const MAX_UNPACKED_BYTES: u64 = 400 * 1024 * 1024;

/// Accepts a raw ID or any Web Store URL containing one (32 chars, a–p).
pub fn parse_id(input: &str) -> Option<String> {
    input
        .split(|c: char| !c.is_ascii_alphanumeric())
        .rfind(|t| t.len() == 32 && t.bytes().all(|b| (b'a'..=b'p').contains(&b)))
        .map(str::to_string)
}

/// Whether `id` has the shape of a Chrome extension ID (32 letters a to p, as the Web Store gives them).
pub fn is_extension_id(id: &str) -> bool {
    id.len() == 32 && id.chars().all(|c| ('a'..='p').contains(&c))
}

/// The extension ID of a Web Store detail page: `https://chromewebstore.google.com/detail/<name>/<id>`,
/// or the older `https://chrome.google.com/webstore/detail/...`. None for any other address.
pub fn detail_page_id(address: &str) -> Option<String> {
    let u = url::Url::parse(address).ok()?;
    if u.scheme() != "https" {
        return None;
    }
    match u.host_str()? {
        "chromewebstore.google.com" => {}
        "chrome.google.com" if u.path().starts_with("/webstore/") => {}
        _ => return None,
    }
    if !u.path().contains("/detail/") {
        return None;
    }
    parse_id(u.path())
}

fn zip_part(b: &[u8]) -> Result<&[u8]> {
    if b.len() < 16 || &b[0..4] != b"Cr24" {
        bail!("download was not a CRX file");
    }
    let ver = u32::from_le_bytes(b[4..8].try_into()?);
    let start = match ver {
        3 => 12 + u32::from_le_bytes(b[8..12].try_into()?) as usize,
        2 => {
            16 + u32::from_le_bytes(b[8..12].try_into()?) as usize
                + u32::from_le_bytes(b[12..16].try_into()?) as usize
        }
        v => bail!("unsupported CRX version {v}"),
    };
    b.get(start..).ok_or_else(|| anyhow!("truncated CRX"))
}

/// Unpacks the zip part of a CRX into `dir`, refusing path escapes and oversized archives.
fn unpack(buf: &[u8], dir: &Path) -> Result<()> {
    let mut ar = zip::ZipArchive::new(Cursor::new(zip_part(buf)?))?;
    let mut total: u64 = 0;
    for i in 0..ar.len() {
        let mut f = ar.by_index(i)?;
        let Some(rel) = f.enclosed_name() else {
            continue;
        }; // blocks zip-slip
           // Chrome adds _metadata/ ; WebView2 refuses folders starting with '_' (but _locales is fine).
        if rel
            .components()
            .next()
            .map(|c| c.as_os_str() == "_metadata")
            .unwrap_or(false)
        {
            continue;
        }
        total = total.saturating_add(f.size());
        if total > MAX_UNPACKED_BYTES {
            bail!("extension is too large once unpacked");
        }
        let out = dir.join(&rel);
        if f.is_dir() {
            fs::create_dir_all(&out)?;
        } else {
            if let Some(p) = out.parent() {
                fs::create_dir_all(p)?;
            }
            let mut o = fs::File::create(&out)?;
            // Never trust the declared size alone.
            let mut limited = (&mut f).take(MAX_UNPACKED_BYTES);
            std::io::copy(&mut limited, &mut o)?;
        }
    }
    Ok(())
}

/// Blocking: call from a worker thread. Returns (folder, display name).
pub fn install(root: &Path, id: &str) -> Result<(PathBuf, String)> {
    let url = format!(
        "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=130.0.0.0&acceptformat=crx2,crx3&x=id%3D{id}%26uc"
    );
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout(Duration::from_secs(90))
        .user_agent(USER_AGENT)
        .build();
    let resp = agent
        .get(&url)
        .call()
        .map_err(|e| anyhow!("download failed: {e}"))?;
    let mut buf = Vec::new();
    let read = resp
        .into_reader()
        .take(MAX_CRX_BYTES + 1)
        .read_to_end(&mut buf)?;
    if read as u64 > MAX_CRX_BYTES {
        bail!("extension download is too large");
    }

    let exts = root.join("extensions");
    let tmp = exts.join(format!("_tmp_{id}"));
    let old = exts.join(format!("_old_{id}"));
    let _ = fs::remove_dir_all(&tmp);
    let _ = fs::remove_dir_all(&old);
    fs::create_dir_all(&tmp)?;

    // Any failure while unpacking must not leave a half-written staging folder behind.
    if let Err(e) = unpack(&buf, &tmp) {
        let _ = fs::remove_dir_all(&tmp);
        return Err(e);
    }
    drop(buf); // free the download before doing the rest

    if !tmp.join("manifest.json").is_file() {
        let _ = fs::remove_dir_all(&tmp);
        bail!("package has no manifest.json");
    }
    let name = info_for(&tmp, id).name;

    // Swap the new version in without ever deleting the old one first: if anything fails the
    // previously installed version is put back.
    let dest = exts.join(id);
    let had_old = dest.exists();
    if had_old {
        if let Err(e) = fs::rename(&dest, &old) {
            let _ = fs::remove_dir_all(&tmp);
            return Err(e.into());
        }
    }
    if let Err(e) = fs::rename(&tmp, &dest) {
        if had_old {
            let _ = fs::rename(&old, &dest);
        }
        let _ = fs::remove_dir_all(&tmp);
        return Err(e.into());
    }
    let _ = fs::remove_dir_all(&old);
    Ok((dest, name))
}

pub fn remove(root: &Path, dir: &str) -> Result<()> {
    if dir.is_empty() || dir.contains(['/', '\\']) || dir.starts_with('.') || dir.starts_with('_') {
        bail!("invalid extension folder");
    }
    fs::remove_dir_all(root.join("extensions").join(dir))?;
    Ok(())
}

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
    if let Some(k) = s.strip_prefix("__MSG_").and_then(|x| x.strip_suffix("__")) {
        let loc = m["default_locale"].as_str().unwrap_or("en");
        for l in [loc, "en"] {
            if let Some(j) = read_json(&dir.join("_locales").join(l).join("messages.json")) {
                if let Some(obj) = j.as_object() {
                    for (key, val) in obj {
                        if key.eq_ignore_ascii_case(k) {
                            if let Some(msg) = val["message"].as_str() {
                                return msg.to_string();
                            }
                        }
                    }
                }
            }
        }
    }
    s.to_string()
}

fn info_for(dir: &Path, folder: &str) -> ExtInfo {
    let m = read_json(&dir.join("manifest.json")).unwrap_or(Value::Null);
    let name = localized(dir, &m, m["name"].as_str().unwrap_or(folder));
    let version = m["version"].as_str().unwrap_or("").to_string();
    let icon = m["icons"]
        .as_object()
        .and_then(|o| {
            o.iter()
                .filter_map(|(k, v)| Some((k.parse::<u32>().ok()?, v.as_str()?)))
                .max_by_key(|x| x.0)
        })
        .and_then(|(_, rel)| {
            let path = dir.join(rel.trim_start_matches('/'));
            let bytes = fs::read(&path).ok().filter(|b| b.len() < 300_000)?;
            let mime = if rel.ends_with(".svg") {
                "image/svg+xml"
            } else {
                "image/png"
            };
            Some(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
        });
    let description = localized(dir, &m, m["description"].as_str().unwrap_or(""));
    let permissions: Vec<String> = ["permissions", "host_permissions"]
        .iter()
        .flat_map(|k| m[*k].as_array().cloned().unwrap_or_default())
        .filter_map(|p| p.as_str().map(str::to_string))
        .collect();
    let is_store_id = is_extension_id(folder);
    let page_url = |rel: Option<&str>| {
        rel.filter(|_| is_store_id)
            .map(|r| format!("chrome-extension://{folder}/{}", r.trim_start_matches('/')))
    };
    let options_rel = m["options_ui"]["page"]
        .as_str()
        .or(m["options_page"].as_str());
    let popup_rel = m["action"]["default_popup"]
        .as_str()
        .or(m["browser_action"]["default_popup"].as_str())
        .or(m["page_action"]["default_popup"].as_str());
    ExtInfo {
        dir: folder.to_string(),
        name,
        version,
        icon,
        description,
        permissions,
        options_url: page_url(options_rel),
        popup_url: page_url(popup_rel),
    }
}

pub fn list(root: &Path) -> Vec<ExtInfo> {
    let mut v = Vec::new();
    if let Ok(rd) = fs::read_dir(root.join("extensions")) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('_') || !e.path().join("manifest.json").is_file() {
                continue;
            }
            v.push(info_for(&e.path(), &name));
        }
    }
    v.sort_by_key(|a| a.name.to_lowercase());
    v
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const ID: &str = "abcdefghijklmnopabcdefghijklmnop";

    /// A zip with the given files, as the zip part of a Chrome package holds them.
    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut w = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, body) in files {
            w.start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            w.write_all(body).unwrap();
        }
        w.finish().unwrap().into_inner()
    }

    /// A CRX3 file: magic, version 3, a header of 4 bytes, then the zip.
    fn crx3(zip: &[u8]) -> Vec<u8> {
        let mut b = b"Cr24".to_vec();
        b.extend(3u32.to_le_bytes());
        b.extend(4u32.to_le_bytes());
        b.extend(b"HDR!");
        b.extend(zip);
        b
    }

    /// A CRX2 file: magic, version 2, key and signature lengths, key, signature, then the zip.
    fn crx2(zip: &[u8]) -> Vec<u8> {
        let mut b = b"Cr24".to_vec();
        b.extend(2u32.to_le_bytes());
        b.extend(3u32.to_le_bytes());
        b.extend(2u32.to_le_bytes());
        b.extend(b"KEY");
        b.extend(b"SG");
        b.extend(zip);
        b
    }

    /// A fresh folder for a test, removed before use.
    fn scratch(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("poof-store-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn store_addresses_give_the_extension_id() {
        assert_eq!(
            parse_id(&format!(
                "https://chromewebstore.google.com/detail/color-picker/{ID}"
            )),
            Some(ID.to_string())
        );
        assert_eq!(
            parse_id(&format!(
                "https://chrome.google.com/webstore/detail/x/{ID}?hl=en"
            )),
            Some(ID.to_string())
        );
        assert_eq!(parse_id(ID), Some(ID.to_string()));
        assert_eq!(parse_id("https://example.com/abc"), None);
        assert_eq!(parse_id("https://example.com/detail/not-an-id"), None);
    }

    #[test]
    fn only_web_store_detail_pages_give_an_extension() {
        let id = "abcdefghijklmnopabcdefghijklmnop";
        assert_eq!(
            detail_page_id(&format!(
                "https://chromewebstore.google.com/detail/color-picker/{id}"
            )),
            Some(id.to_string())
        );
        assert_eq!(
            detail_page_id(&format!("https://chrome.google.com/webstore/detail/x/{id}")),
            Some(id.to_string())
        );
        assert_eq!(
            detail_page_id(&format!("http://chromewebstore.google.com/detail/x/{id}")),
            None
        );
        assert_eq!(
            detail_page_id(&format!("https://example.com/detail/x/{id}")),
            None
        );
        assert_eq!(
            detail_page_id(&format!("https://chromewebstore.google.com/category/{id}")),
            None
        );
        assert_eq!(
            detail_page_id("https://chromewebstore.google.com/detail/x/not-an-id"),
            None
        );
    }

    #[test]
    fn crx3_and_crx2_packages_give_their_zip() {
        let zip = zip_of(&[("manifest.json", b"{}")]);
        assert_eq!(zip_part(&crx3(&zip)).unwrap(), zip.as_slice());
        assert_eq!(zip_part(&crx2(&zip)).unwrap(), zip.as_slice());
    }

    #[test]
    fn anything_else_is_refused_as_a_package() {
        assert!(zip_part(b"<html>not an extension</html>").is_err());
        let mut v9 = b"Cr24".to_vec();
        v9.extend(9u32.to_le_bytes());
        v9.extend([0u8; 8]);
        assert!(zip_part(&v9).is_err());
    }

    #[test]
    fn unpacking_writes_the_files_and_skips_the_store_metadata() {
        let zip = zip_of(&[
            ("manifest.json", br#"{"name":"X","version":"1"}"#),
            ("js/background.js", b"// hi"),
            ("_metadata/verified_contents.json", b"[]"),
        ]);
        let dir = scratch("unpack");
        unpack(&crx3(&zip), &dir).unwrap();
        assert!(dir.join("manifest.json").is_file());
        assert!(dir.join("js/background.js").is_file());
        assert!(!dir.join("_metadata").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unpacking_never_writes_outside_the_folder() {
        let zip = zip_of(&[("manifest.json", b"{}"), ("../escape.txt", b"nope")]);
        let root = scratch("escape");
        let dir = root.join("ext");
        fs::create_dir_all(&dir).unwrap();
        unpack(&crx3(&zip), &dir).unwrap();
        assert!(!root.join("escape.txt").exists());
        assert!(dir.join("manifest.json").is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn a_store_extension_gets_addresses_for_its_options_and_popup() {
        let dir = scratch("store-urls");
        let folder = dir.join(ID);
        fs::create_dir_all(&folder).unwrap();
        fs::write(
            folder.join("manifest.json"),
            r#"{"name":"Color Picker","version":"1.0",
                "options_ui":{"page":"/options.html"},
                "action":{"default_popup":"popup.html"}}"#,
        )
        .unwrap();
        let info = info_for(&folder, ID);
        assert_eq!(
            info.options_url.as_deref(),
            Some(format!("chrome-extension://{ID}/options.html").as_str())
        );
        assert_eq!(
            info.popup_url.as_deref(),
            Some(format!("chrome-extension://{ID}/popup.html").as_str())
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn older_manifest_keys_still_give_addresses_and_other_folders_get_none() {
        let dir = scratch("old-keys");
        let store = dir.join(ID);
        fs::create_dir_all(&store).unwrap();
        fs::write(
            store.join("manifest.json"),
            r#"{"name":"Old","version":"1","options_page":"legacy.html",
                "browser_action":{"default_popup":"old-popup.html"}}"#,
        )
        .unwrap();
        let info = info_for(&store, ID);
        assert!(info.options_url.unwrap().ends_with("/legacy.html"));
        assert!(info.popup_url.unwrap().ends_with("/old-popup.html"));

        let dev = dir.join("my-unpacked");
        fs::create_dir_all(&dev).unwrap();
        fs::write(
            dev.join("manifest.json"),
            r#"{"name":"Dev","version":"1","options_page":"o.html","action":{"default_popup":"p.html"}}"#,
        )
        .unwrap();
        let info = info_for(&dev, "my-unpacked");
        assert!(info.options_url.is_none() && info.popup_url.is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
