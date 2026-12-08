//! Chromium extension loading.
//!
//! On Windows we use WebView2's `Profile.AddBrowserExtension`, which loads *unpacked* Chromium
//! (MV2/MV3) extensions into the profile's user-data folder. Drop each extension (a folder with
//! manifest.json) into `<data dir>/extensions/<name>/`.
pub mod store;

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;
use wry::WebView;

/// The ID WebView2 gave each loaded extension, by its folder name. An unpacked extension's ID comes from its
/// manifest's `key` when there is one, and from its path otherwise, so it is not always the folder's name:
/// the extension's own pages are addressed with the ID WebView2 knows.
static LOADED_IDS: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());

/// Records the ID WebView2 gave the extension in folder `folder`.
pub fn record_id(folder: &str, id: &str) {
    if let Ok(mut ids) = LOADED_IDS.lock() {
        ids.insert(folder.to_string(), id.to_string());
    }
}

/// The ID WebView2 gave the extension in folder `folder`, once it has loaded.
pub fn real_id(folder: &str) -> Option<String> {
    LOADED_IDS.lock().ok()?.get(folder).cloned()
}

/// `url` with the ID WebView2 knows for its extension, when it is an extension page whose folder has loaded.
pub fn with_real_id(url: &str) -> String {
    let Ok(mut u) = url::Url::parse(url) else {
        return url.to_string();
    };
    if u.scheme() != "chrome-extension" {
        return url.to_string();
    }
    let Some(folder) = u.host_str().map(str::to_string) else {
        return url.to_string();
    };
    match real_id(&folder) {
        Some(id) if id != folder && u.set_host(Some(&id)).is_ok() => u.to_string(),
        _ => url.to_string(),
    }
}

/// Loads every extension in `dir` except the ones the user turned off (`disabled` lists their folder
/// names). A change to that list applies at the next start.
pub fn load_all(wv: &WebView, dir: &Path, disabled: &[String]) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for e in rd.flatten() {
        let p = e.path();
        // WebView2 rejects names starting with '_' (e.g. our _tmp_ staging dirs).
        if e.file_name().to_string_lossy().starts_with('_') {
            continue;
        }
        if disabled.contains(&e.file_name().to_string_lossy().to_string()) {
            continue;
        }
        if p.join("manifest.json").is_file() {
            add(wv, &p);
        }
    }
}

#[cfg(windows)]
pub fn add(wv: &WebView, path: &Path) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2BrowserExtension, ICoreWebView2Profile7, ICoreWebView2_13,
    };
    use webview2_com::{take_pwstr, ProfileAddBrowserExtensionCompletedHandler};
    use windows::core::{Interface, HSTRING, PWSTR};
    use wry::WebViewExtWindows;

    let path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    // WebView2 dislikes the verbatim prefix that canonicalize() adds.
    let s = path
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .to_string();
    let name = s.clone();
    let folder = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();

    unsafe {
        let res: windows::core::Result<()> = (|| {
            let core = wv.controller().CoreWebView2()?;
            let core13: ICoreWebView2_13 = core.cast()?;
            let profile: ICoreWebView2Profile7 = core13.Profile()?.cast()?;
            let handler =
                ProfileAddBrowserExtensionCompletedHandler::create(Box::new(move |r, ext| {
                    match r {
                        Ok(()) => {
                            log::info!("extension loaded: {name}");
                            // The ID WebView2 gave it: its pages are addressed with this one.
                            if let Some(ext) = ext {
                                if let Ok(id) = browser_extension_id(&ext) {
                                    record_id(&folder, &id);
                                }
                            }
                        }
                        Err(e) => log::warn!("extension failed ({name}): {e}"),
                    }
                    Ok(())
                }));
            profile.AddBrowserExtension(&HSTRING::from(s.as_str()), &handler)
        })();
        if let Err(e) = res {
            log::warn!("AddBrowserExtension error: {e}");
        }
    }

    /// The extension's ID, as WebView2 reports it.
    unsafe fn browser_extension_id(
        ext: &ICoreWebView2BrowserExtension,
    ) -> windows::core::Result<String> {
        let mut id = PWSTR::null();
        ext.Id(&mut id)?;
        Ok(take_pwstr(id))
    }
}

#[cfg(not(windows))]
pub fn add(_wv: &WebView, path: &Path) {
    log::warn!(
        "extensions not supported by this backend yet (would load {}). \
         Needs a CEF backend on Linux/macOS.",
        path.display()
    );
}
