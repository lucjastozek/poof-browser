//! Undo for destructive sidebar actions: closing tabs, clearing, removing a favorite or pin,
//! deleting a folder or a space. Each action pushes one entry and shows one toast with Undo;
//! Ctrl+Z in the sidebar (or the Undo button) restores the latest entry.
//!
//! Nothing here keeps a WebView alive: a restored tab comes back asleep and loads when shown.

use super::*;
use crate::state::{LinkRule, SidebarFile};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

mod restore;

/// Undo entries kept; the oldest is dropped first.
const MAX_UNDO: usize = 10;
/// Longest name of a tab or space in an undo label, in characters.
pub(super) const LABEL_NAME_MAX: usize = 30;
/// Longest tab name in an undo label, in characters (tabs show more of their title).
const LABEL_TAB_NAME_MAX: usize = 36;

/// How long after an undoable action Ctrl+Z also works while a page has focus (unless the page
/// is editing text), so it does not steal a page's own undo for long.
const SOFT_UNDO_MS: u64 = 8_000;
static UNDO_UNTIL: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// True while Ctrl+Z from a page should be offered as undo (read by the key handler).
pub(super) fn undo_window_open() -> bool {
    now_ms() < UNDO_UNTIL.load(Ordering::Relaxed)
}

fn open_undo_window() {
    UNDO_UNTIL.store(now_ms() + SOFT_UNDO_MS, Ordering::Relaxed);
}

/// Is the page's focused element something that has its own undo (a field, an editor, a frame)?
const EDITING_JS: &str = "(()=>{let a=document.activeElement;while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;return !!(a&&(a.isContentEditable||/^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(a.tagName)))})()";

/// A tab taken out of `Browser::tabs`, with the position it had there.
pub(super) struct ClosedTab {
    pub(super) index: usize,
    pub(super) tab: Tab,
    pub(super) was_visible: bool,
}

/// What closing collected while an undoable command runs (see `close_tab`).
#[derive(Default)]
pub(super) struct UndoRec {
    closed: Vec<ClosedTab>,
    /// Pinned or favorite tabs that were only reset to their home page: (id, url, was visible).
    resets: Vec<(String, String, bool)>,
}

impl UndoRec {
    pub(super) fn closed_tab(&mut self, index: usize, tab: Tab, was_visible: bool) {
        self.closed.push(ClosedTab {
            index,
            tab,
            was_visible,
        });
    }

    pub(super) fn reset(&mut self, id: &str, url: &str, was_visible: bool) {
        self.resets
            .push((id.to_string(), url.to_string(), was_visible));
    }
}

pub(super) enum Undo {
    Tabs {
        closed: Vec<ClosedTab>,
        resets: Vec<(String, String, bool)>,
    },
    Folder {
        folder: TabFolder,
        members: Vec<String>,
        files: Vec<String>,
    },
    File {
        file: SidebarFile,
        index: usize,
    },
    Kind {
        id: String,
        kind: Kind,
        space_id: Option<String>,
        home: String,
    },
    Space {
        space: Space,
        index: usize,
        tabs: Vec<ClosedTab>,
        folders: Vec<TabFolder>,
        rules: Vec<LinkRule>,
        fallback: Option<RuleTarget>,
        files: Vec<(usize, SidebarFile)>,
        was_current: bool,
    },
}

/// A tab's name for a label: its title, else its address, clipped.
pub(super) fn name_of(title: &str, url: &str) -> String {
    let t = title.trim();
    clip(if t.is_empty() { url } else { t }, LABEL_TAB_NAME_MAX)
}

impl Browser {
    /// Shows the toast with the label and keeps the entry until the undo window closes.
    pub(super) fn push_undo(&mut self, label: String, undo: Undo) {
        self.call_sidebar("__undoToast", &json!(label));
        open_undo_window();
        self.undo_stack.push((label, undo));
        if self.undo_stack.len() > MAX_UNDO {
            self.undo_stack.remove(0);
        }
    }

    /// Turns what `close_tab` collected into one undo entry.
    fn finish_tab_undo(&mut self) {
        let Some(rec) = self.undo_rec.take() else {
            return;
        };
        let n = rec.closed.len() + rec.resets.len();
        if n == 0 {
            return;
        }
        let label = if n > 1 {
            format!("Closed {n} tabs")
        } else if let Some(c) = rec.closed.first() {
            format!("Closed “{}”", name_of(c.tab.display_title(), &c.tab.url))
        } else {
            let id = &rec.resets[0].0;
            let name = self
                .tabs
                .iter()
                .find(|t| &t.id == id)
                .map(|t| name_of(t.display_title(), &t.home))
                .unwrap_or_default();
            format!("Reset “{name}” to its pinned page")
        };
        self.push_undo(
            label,
            Undo::Tabs {
                closed: rec.closed,
                resets: rec.resets,
            },
        );
    }

    pub(super) fn close_tab_undoable(&mut self, id: &str) -> Result<()> {
        self.undo_rec = Some(UndoRec::default());
        let result = self.close_tab(id);
        self.finish_tab_undo();
        result
    }

    pub(super) fn clear_tabs_undoable(&mut self) -> Result<()> {
        self.undo_rec = Some(UndoRec::default());
        let result = self.clear_tabs();
        self.finish_tab_undo();
        result
    }
}
