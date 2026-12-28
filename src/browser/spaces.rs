//! Spaces: groups of tabs that share a profile and a color.

use super::*;

/// Longest space or profile name, in characters.
const NAME_MAX: usize = 40;
/// Colour of a new space.
const DEFAULT_SPACE_COLOR: &str = "#6dc5e2";

impl Browser {
    pub(super) fn cur_space(&self) -> &Space {
        self.p
            .spaces
            .iter()
            .find(|s| s.id == self.p.current_space)
            .unwrap_or(&self.p.spaces[0])
    }

    /// Tabs reachable from the current space, in sidebar order.
    pub(super) fn space_tab_ids(&self) -> Vec<String> {
        self.tabs
            .iter()
            .filter(|t| {
                t.space_id.as_deref() == Some(self.p.current_space.as_str())
                    || t.kind == Kind::Favorite
            })
            .map(|t| t.id.clone())
            .collect()
    }

    pub(super) fn restore_space_tab(&mut self) -> Result<()> {
        let sp = self.p.current_space.clone();
        let remembered = self
            .active
            .get(&sp)
            .cloned()
            .filter(|id| self.tabs.iter().any(|t| &t.id == id));
        let pick = remembered.or_else(|| {
            self.tabs
                .iter()
                .filter(|t| t.space_id.as_deref() == Some(sp.as_str()))
                .min_by_key(|t| (t.kind != Kind::Pinned) as u8)
                .map(|t| t.id.clone())
        });
        if let Some(id) = pick {
            self.activate(&id)?;
        } else if self.devtools_open {
            self.close_devtools();
        }
        Ok(())
    }

    pub(super) fn switch_space(&mut self, id: &str) -> Result<()> {
        self.switch_space_with(id, false)
    }

    /// With `tabs_first`, the new space's tab list is shown before its page exists: creating a
    /// WebView takes hundreds of milliseconds, and a swipe must not wait for it.
    pub(super) fn switch_space_with(&mut self, id: &str, tabs_first: bool) -> Result<()> {
        if !self.p.spaces.iter().any(|s| s.id == id) || self.p.current_space == id {
            return Ok(());
        }
        self.hide_visible(); // starts auto-PiP for the outgoing tab
        self.p.current_space = id.to_string();
        if tabs_first {
            self.switching_space.set(true);
            self.push_state();
            self.switching_space.set(false);
        }
        self.restore_space_tab()?;
        self.save();
        Ok(())
    }

    pub(super) fn cycle_space(&mut self, dir: i32) -> Result<()> {
        let n = self.p.spaces.len() as i32;
        let cur = self
            .p
            .spaces
            .iter()
            .position(|s| s.id == self.p.current_space)
            .unwrap_or(0) as i32;
        let next = (cur + dir).rem_euclid(n) as usize;
        let id = self.p.spaces[next].id.clone();
        self.switch_space(&id)
    }

    /// Creates a space (with a new profile if asked) and switches to it.
    pub(super) fn add_space(&mut self, space: NewSpace) -> Result<()> {
        let NewSpace {
            name,
            icon,
            color,
            profile_id,
            new_profile,
        } = space;
        let pid = match new_profile
            .map(|n| clip(n.trim(), NAME_MAX))
            .filter(|n| !n.is_empty())
        {
            Some(n) => {
                let profile = Profile::new(n);
                let id = profile.id.clone();
                self.p.profiles.push(profile);
                id
            }
            None => profile_id
                .filter(|id| self.p.profiles.iter().any(|p| &p.id == id))
                .unwrap_or_else(|| self.cur_space().profile_id.clone()),
        };
        let id = new_id();
        self.p.spaces.push(Space {
            id: id.clone(),
            profile_id: pid,
            name: clip(name.trim(), NAME_MAX),
            icon: clean_icon(&icon),
            color: if ok_color(&color) {
                color
            } else {
                DEFAULT_SPACE_COLOR.into()
            },
        });
        self.switch_space(&id)?;
        Ok(())
    }

    /// Renames a space and changes its icon or colour.
    pub(super) fn edit_space(&mut self, id: &str, name: &str, icon: &str, color: String) {
        if let Some(s) = self.p.spaces.iter_mut().find(|s| s.id == id) {
            s.name = clip(name.trim(), NAME_MAX);
            s.icon = clean_icon(icon);
            if ok_color(&color) {
                s.color = color;
            }
        }
        self.save();
        self.sync_scrollbar();
    }

    pub(super) fn delete_space(&mut self, id: &str) -> Result<()> {
        if self.p.spaces.len() <= 1 {
            return Ok(());
        }
        if self.p.current_space == id {
            self.hide_visible();
        }
        self.tabs.retain(|t| t.space_id.as_deref() != Some(id));
        self.p.spaces.retain(|s| s.id != id);
        // Folders of a deleted space would otherwise live in state.json forever.
        self.p.folders.retain(|f| f.space_id != id);
        self.active.remove(id);
        if self.p.current_space == id {
            self.p.current_space = self.p.spaces[0].id.clone();
            self.restore_space_tab()?;
        }
        self.prune_ext_done();
        self.prune_link_rules();
        self.save();
        Ok(())
    }
}
