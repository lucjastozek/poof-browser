//! Saved logins of Google Chrome. Chrome keeps the same `Login Data` and `Local State` files as
//! Arc, so the Chromium reader is shared; only the folder and the profile names differ.

use super::{arc_location, read_all_logins, ArcImport, ArcProfile};
use anyhow::{bail, Result};
use std::{
    collections::{BTreeSet, HashMap},
    path::PathBuf,
};

/// Chrome's `User Data` folder for the current Windows user.
fn user_data() -> Option<PathBuf> {
    dirs::data_local_dir().map(|local| local.join("Google").join("Chrome").join("User Data"))
}

/// Reads the saved logins of every Chrome profile that has any.
pub fn import_chrome() -> Result<ArcImport> {
    let Some(user_data) = user_data().filter(|dir| dir.join("Local State").is_file()) else {
        bail!("Chrome's data folder was not found. Is Chrome installed for this Windows user?");
    };
    let profile_dirs: BTreeSet<String> = arc_location::profiles_with_logins(&user_data)
        .into_iter()
        .collect();
    if profile_dirs.is_empty() {
        bail!("Chrome has no saved passwords to import.");
    }
    let names = arc_location::profile_names(&user_data);
    let mut notes = Vec::new();
    let mut logins = read_all_logins(&user_data, &profile_dirs, &mut notes);
    let profiles = profile_dirs
        .into_iter()
        .map(|dir| ArcProfile {
            name: profile_name(&names, &dir),
            favorites: Vec::new(),
            logins: logins.remove(&dir).unwrap_or_default(),
            dir,
        })
        .collect();
    Ok(ArcImport {
        profiles,
        spaces: Vec::new(),
        notes,
    })
}

/// What poof calls an imported Chrome profile. Chromium's generic "Person 1" is not useful.
fn profile_name(names: &HashMap<String, String>, dir: &str) -> String {
    let named = names
        .get(dir)
        .map(|n| n.trim())
        .filter(|n| !n.is_empty() && !n.starts_with("Person "));
    match named {
        Some(name) => name.to_string(),
        None if dir == "Default" => "Chrome".into(),
        None => format!("Chrome {dir}"),
    }
}
