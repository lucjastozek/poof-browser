//! Space schedules: "at these times, open that space".

use serde::{Deserialize, Serialize};

/// Most schedule rules a user can keep.
pub const SCHEDULES_MAX: usize = 20;

/// "At [start] to [end], open [space]". Times are local "HH:MM"; a range may cross midnight.
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct SpaceSchedule {
    pub start: String,
    pub end: String,
    pub space: String,
}

fn minutes_of(hhmm: &str) -> Option<u16> {
    let (h, m) = hhmm.split_once(':')?;
    let (h, m) = (h.parse::<u16>().ok()?, m.parse::<u16>().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

impl SpaceSchedule {
    /// Both times are real "HH:MM" values.
    pub fn is_valid(&self) -> bool {
        minutes_of(&self.start).is_some() && minutes_of(&self.end).is_some()
    }

    /// True when `minute` (minutes since local midnight) falls inside the range.
    pub fn covers(&self, minute: u16) -> bool {
        match (minutes_of(&self.start), minutes_of(&self.end)) {
            (Some(s), Some(e)) if s < e => (s..e).contains(&minute),
            (Some(s), Some(e)) if s > e => minute >= s || minute < e,
            _ => false,
        }
    }
}
