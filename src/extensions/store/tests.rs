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
