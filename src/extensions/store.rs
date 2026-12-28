//! Chrome Web Store support: downloads a CRX by extension ID, unpacks it into
//! `<data>/extensions/<id>/`, and lists or removes installed extensions. Loading into WebView2
//! is in `extensions/mod.rs`.

use super::manifest::{info_for, ExtInfo};
use anyhow::{anyhow, bail, Result};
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

const MAX_CRX_BYTES: u64 = 120 * 1024 * 1024;
/// Guards against zip bombs.
const MAX_UNPACKED_BYTES: u64 = 400 * 1024 * 1024;
const DOWNLOAD_CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(90);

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

/// Chrome's `_metadata` folder is skipped; WebView2 refuses folders starting with `_`, but
/// `_locales` is fine.
fn is_store_metadata(rel: &Path) -> bool {
    rel.components()
        .next()
        .is_some_and(|c| c.as_os_str() == "_metadata")
}

/// Unpacks the zip part of a CRX into `dir`, refusing path escapes and oversized archives.
fn unpack(buf: &[u8], dir: &Path) -> Result<()> {
    let mut ar = zip::ZipArchive::new(Cursor::new(zip_part(buf)?))?;
    let mut total: u64 = 0;
    for i in 0..ar.len() {
        let mut f = ar.by_index(i)?;
        // `enclosed_name` drops entries that would escape `dir` (zip-slip).
        let Some(rel) = f.enclosed_name() else {
            continue;
        };
        if is_store_metadata(&rel) {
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

fn download_crx(id: &str) -> Result<Vec<u8>> {
    let url = format!(
        "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=130.0.0.0&acceptformat=crx2,crx3&x=id%3D{id}%26uc"
    );
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(DOWNLOAD_CONNECT_TIMEOUT)
        .timeout(DOWNLOAD_TIMEOUT)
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
    Ok(buf)
}

/// Moves the staged folder `tmp` to `dest`. The old version stays in place until the new one is
/// there; if that fails, the old version is put back.
fn swap_in(tmp: &Path, dest: &Path, old: &Path) -> Result<()> {
    let had_old = dest.exists();
    if had_old {
        if let Err(e) = fs::rename(dest, old) {
            let _ = fs::remove_dir_all(tmp);
            return Err(e.into());
        }
    }
    if let Err(e) = fs::rename(tmp, dest) {
        if had_old {
            let _ = fs::rename(old, dest);
        }
        let _ = fs::remove_dir_all(tmp);
        return Err(e.into());
    }
    let _ = fs::remove_dir_all(old);
    Ok(())
}

/// Blocking: call from a worker thread. Returns (folder, display name).
pub fn install(root: &Path, id: &str) -> Result<(PathBuf, String)> {
    let buf = download_crx(id)?;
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
    drop(buf);

    if !tmp.join("manifest.json").is_file() {
        let _ = fs::remove_dir_all(&tmp);
        bail!("package has no manifest.json");
    }
    let name = info_for(&tmp, id).name;
    let dest = exts.join(id);
    swap_in(&tmp, &dest, &old)?;
    Ok((dest, name))
}

pub fn remove(root: &Path, dir: &str) -> Result<()> {
    if dir.is_empty() || dir.contains(['/', '\\']) || dir.starts_with('.') || dir.starts_with('_') {
        bail!("invalid extension folder");
    }
    fs::remove_dir_all(root.join("extensions").join(dir))?;
    Ok(())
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
mod tests;
