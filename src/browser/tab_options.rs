//! What the user sets on one tab from its menu: its own name, and keeping it awake.

use super::*;

/// Longest name a tab can be given. Sidebar rows truncate anything longer anyway.
const TAB_NAME_MAX: usize = 80;

/// The name a typed tab name stands for, trimmed and clipped. `None` means the tab has no name
/// of its own, so the page title shows again.
pub(super) fn clean_tab_name(name: &str) -> Option<String> {
    let name = clip(name.trim(), TAB_NAME_MAX);
    (!name.is_empty()).then_some(name)
}

impl Browser {
    /// Gives a tab its own name; an empty name goes back to the page title.
    pub(super) fn rename_tab(&mut self, id: &str, name: &str) {
        let name = clean_tab_name(name);
        let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) else {
            return;
        };
        if t.custom_title != name {
            t.custom_title = name;
            self.save();
        }
    }

    /// Keeps a tab from being put to sleep automatically. Putting it to sleep by hand still
    /// works, because that is the user's own choice in the moment.
    pub(super) fn set_keep_awake(&mut self, id: &str, on: bool) {
        let Some(t) = self.tabs.iter_mut().find(|t| t.id == id) else {
            return;
        };
        if t.keep_awake != on {
            t.keep_awake = on;
            self.save();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::clean_tab_name;

    #[test]
    fn tab_names_are_trimmed_and_blank_names_mean_no_name() {
        assert_eq!(clean_tab_name("  Docs  ").as_deref(), Some("Docs"));
        assert_eq!(clean_tab_name("   "), None);
        assert_eq!(clean_tab_name(""), None);
    }

    #[test]
    fn long_tab_names_are_clipped_to_the_maximum() {
        let long = "x".repeat(200);
        assert_eq!(clean_tab_name(&long).map(|n| n.chars().count()), Some(80));
    }
}
