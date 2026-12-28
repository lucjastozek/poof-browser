//! The browsing history file (history.json), kept apart from state.json so frequent writes stay small.

use super::storage::{read_json, write_json_atomically};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// One visited page.
#[derive(Serialize, Deserialize, Clone)]
pub struct HistoryEntry {
    pub id: String,
    pub profile_id: String,
    pub url: String,
    #[serde(default)]
    pub title: String,
    /// Unix seconds.
    pub ts: u64,
}

pub fn load_history(path: &Path) -> Vec<HistoryEntry> {
    read_json(path).unwrap_or_default()
}

pub fn save_history(entries: &[HistoryEntry], path: &Path) -> bool {
    write_json_atomically(entries, path, false)
}
