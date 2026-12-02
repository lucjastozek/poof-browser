//! Backup: spaces (with pinned tabs and folders), favorites, boosts, link rules, shortcuts and
//! space schedules go into one `.poof` file, and come back from one. Importing first shows a
//! preview (`preview_backup`) and then merges what the person picked (`apply_backup`): nothing
//! that is already here is replaced, except boosts when asked. Passwords, cookies, history and
//! open tabs are never exported.

use super::*;
use crate::state::{clean_pattern, Boost, LinkRule, SpaceSchedule, BOOSTS_MAX, SCHEDULES_MAX};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

mod apply;
mod export;
mod preview;

const FORMAT: &str = "poof-backup";
const VERSION: u32 = 1;
/// Biggest backup file read (the UI checks too).
pub(super) const BACKUP_MAX_BYTES: usize = 8 << 20;
const SPACES_MAX: usize = 100;
const TABS_MAX: usize = 2000;
const FAVORITES_MAX: usize = 500;
const RULES_MAX: usize = 200;
const DEFAULT_COLOR: &str = "#6dc5e2";

#[derive(Serialize, Deserialize, Default)]
pub(super) struct Backup {
    #[serde(default)]
    format: String,
    #[serde(default)]
    version: u32,
    #[serde(default)]
    created: u64,
    #[serde(default)]
    profiles: Vec<BProfile>,
    #[serde(default)]
    spaces: Vec<BSpace>,
    #[serde(default)]
    favorites: Vec<BTab>,
    #[serde(default)]
    boosts: Vec<Boost>,
    #[serde(default)]
    link_rules: Vec<BRule>,
    #[serde(default)]
    link_fallback: Option<RuleTarget>,
    #[serde(default)]
    shortcuts: HashMap<String, String>,
    #[serde(default)]
    schedules: Vec<SpaceSchedule>,
}

/// Ids inside the file (`id`, `profile`, `space`, `folder`) only link its parts together.
#[derive(Serialize, Deserialize, Clone)]
struct BProfile {
    id: String,
    name: String,
}

#[derive(Serialize, Deserialize, Clone)]
struct BSpace {
    id: String,
    profile: String,
    name: String,
    icon: String,
    color: String,
    #[serde(default)]
    folders: Vec<BFolder>,
    #[serde(default)]
    tabs: Vec<BTab>,
}

#[derive(Serialize, Deserialize, Clone)]
struct BFolder {
    id: String,
    name: String,
    #[serde(default)]
    pinned: bool,
    #[serde(default)]
    collapsed: bool,
    #[serde(default)]
    order: usize,
}

#[derive(Serialize, Deserialize, Clone)]
struct BTab {
    url: String,
    #[serde(default)]
    title: String,
    /// "pinned" or "normal" (a tab inside a folder of the unpinned list).
    #[serde(default)]
    kind: String,
    #[serde(default)]
    folder: Option<String>,
    /// Favorites only.
    #[serde(default)]
    profile: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
struct BRule {
    matches: RuleMatch,
    pattern: String,
    target: RuleTarget,
}

/// The parsed file waiting for the person's choices.
pub(super) type PendingBackup = Option<Box<Backup>>;

#[derive(Deserialize, Default)]
pub(super) struct ApplyChoices {
    #[serde(default)]
    pub spaces: Vec<usize>,
    #[serde(default)]
    pub favorites: bool,
    #[serde(default)]
    pub boosts: bool,
    #[serde(default)]
    pub replace_boosts: bool,
    #[serde(default)]
    pub links: bool,
    #[serde(default)]
    pub shortcuts: bool,
    #[serde(default)]
    pub schedules: bool,
    /// What to do with a space that already exists: "merge", "separate" or "skip".
    #[serde(default)]
    pub existing: String,
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// `YYYY-MM-DD` of a unix time (UTC; only used in a file name).
fn date_of(secs: u64) -> String {
    let z = (secs / 86_400) as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, d)
}

impl Browser {
    fn report_backup(&self, function: &str, value: Value) {
        self.call_sidebar(function, &value);
    }

    fn existing_profile(&self, name: &str) -> Option<&Profile> {
        self.p
            .profiles
            .iter()
            .find(|p| p.name.to_lowercase() == name.trim().to_lowercase())
    }

    fn existing_space(&self, profile_name: &str, name: &str) -> Option<&Space> {
        let profile = self.existing_profile(profile_name)?;
        self.p.spaces.iter().find(|s| {
            s.profile_id == profile.id && s.name.to_lowercase() == name.trim().to_lowercase()
        })
    }
}
