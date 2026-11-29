//! What happens when the browser opens: the space schedule and the "Continue" cards.

use super::*;

/// Most tabs remembered per space for its "Continue" card.
const RESUME_MAX: usize = 5;
/// A card needs at least this many tabs to be worth showing.
const RESUME_MIN: usize = 2;

impl Browser {
    /// Switches to the space a schedule rule names for the current local time. Returns the
    /// space's name when it moved, so the caller can say why.
    pub(super) fn apply_schedule(&mut self, local_min: Option<u16>) -> Option<String> {
        let minute = local_min.filter(|m| *m < 1440)?;
        let space = self
            .p
            .schedules
            .iter()
            .find(|r| r.covers(minute))
            .map(|r| r.space.clone())?;
        if space == self.p.current_space {
            return None;
        }
        let name = self.p.spaces.iter().find(|s| s.id == space)?.name.clone();
        self.p.current_space = space;
        self.save();
        Some(name)
    }

    pub(super) fn set_schedules(&mut self, rules: Vec<SpaceSchedule>) {
        let spaces = &self.p.spaces;
        // A rule whose times don't parse, or whose range is empty, covers no minute: dropped.
        self.p.schedules = rules
            .into_iter()
            .filter(|r| spaces.iter().any(|s| s.id == r.space))
            .filter(|r| (0..1440).any(|m| r.covers(m)))
            .take(crate::state::SCHEDULES_MAX)
            .collect();
        self.save();
    }

    /// Remembers which tabs each space is being used with: loaded tabs join its list (the
    /// visible one last), and tabs that no longer exist or are not saved leave it.
    pub(super) fn update_resume(&mut self) {
        let saved: HashSet<&str> = self.p.saved.iter().map(|s| s.id.as_str()).collect();
        let mut resume = std::mem::take(&mut self.p.resume);
        for t in self.tabs.iter() {
            let Some(space) = t.space_id.as_ref() else {
                continue;
            };
            if t.webview.is_none() || t.kind == Kind::Favorite || !saved.contains(t.id.as_str()) {
                continue;
            }
            let list = resume.entry(space.clone()).or_default();
            let visible = self.visible.as_deref() == Some(t.id.as_str());
            if visible {
                list.retain(|x| x != &t.id);
            }
            if !list.contains(&t.id) {
                list.push(t.id.clone());
            }
        }
        for (space, list) in resume.iter_mut() {
            list.retain(|id| {
                saved.contains(id.as_str())
                    && self
                        .tabs
                        .iter()
                        .any(|t| &t.id == id && t.space_id.as_ref() == Some(space))
            });
            let extra = list.len().saturating_sub(RESUME_MAX);
            list.drain(..extra);
        }
        resume.retain(|_, list| !list.is_empty());
        self.p.resume = resume;
    }

    /// The remembered tabs of a space that still exist, oldest first.
    fn resume_tabs(&self, space: &str) -> Vec<usize> {
        self.p
            .resume
            .get(space)
            .map(|ids| {
                ids.iter()
                    .filter_map(|id| self.tabs.iter().position(|t| &t.id == id))
                    .collect()
            })
            .unwrap_or_default()
    }

    /// On launch, offers the space in use (the current one first) that has tabs left asleep:
    /// one toast whose button wakes just those tabs. Only positions from `resume_tabs` are
    /// used to look up tabs, and `get` keeps a stale position from panicking.
    pub(super) fn offer_resume(&self) {
        let current = self.p.current_space.as_str();
        let mut spaces: Vec<_> = self.p.spaces.iter().collect();
        spaces.sort_by_key(|s| s.id != current);
        for sp in spaces {
            let idx = self.resume_tabs(&sp.id);
            let asleep = idx
                .iter()
                .filter(|&&i| self.tabs.get(i).is_some_and(|t| t.webview.is_none()))
                .count();
            if idx.len() < RESUME_MIN || asleep == 0 {
                continue;
            }
            let msg = format!("{asleep} tabs in {} are asleep", sp.name);
            let m = serde_json::to_string(&msg).unwrap_or_default();
            let id = serde_json::to_string(&sp.id).unwrap_or_default();
            let _ = self.sidebar.evaluate_script(&format!(
                "window.__resumeToast&&window.__resumeToast({m},{id})"
            ));
            return;
        }
    }

    /// Opens the space and wakes only the tabs it was last used with; other sleeping tabs
    /// stay asleep. The most recently used one is shown.
    pub(super) fn resume_space(&mut self, id: &str) -> Result<()> {
        if !self.p.spaces.iter().any(|s| s.id == id) {
            return Ok(());
        }
        let idx = self.resume_tabs(id);
        if idx.is_empty() {
            return Ok(());
        }
        if self.p.current_space != id {
            self.hide_visible();
            self.p.current_space = id.to_string();
        }
        let show = self.tabs[*idx.last().unwrap_or(&idx[0])].id.clone();
        let ids: Vec<String> = idx.iter().map(|&i| self.tabs[i].id.clone()).collect();
        for tab in ids.iter().filter(|t| **t != show) {
            if let Some(i) = self.tabs.iter().position(|t| &t.id == tab) {
                if let Err(e) = self.ensure_webview(i) {
                    log::warn!("could not wake a tab: {e:#}");
                }
            }
        }
        self.activate(&show)?;
        self.save();
        Ok(())
    }
}
