//! Display preferences: interface scale, per-site zoom and the reading view.

use serde::{Deserialize, Serialize};

/// Interface scale bounds and default, in percent of the designed size.
pub const UI_SCALE_MIN: u32 = 90;
pub const UI_SCALE_MAX: u32 = 130;
pub const UI_SCALE_DEFAULT: u32 = 100;
/// Page zoom bounds (WebView2 accepts 0.25 to 5.0).
pub const SITE_ZOOM_MIN: f64 = 0.25;
pub const SITE_ZOOM_MAX: f64 = 5.0;
/// Sites whose zoom is remembered; extra entries are dropped on load.
pub const SITE_ZOOM_SITES_MAX: usize = 300;

pub fn default_ui_scale() -> u32 {
    UI_SCALE_DEFAULT
}

/// Interface scale kept in range and snapped to steps of 5, so the layout never gets odd sizes.
pub fn clamp_ui_scale(percent: u32) -> u32 {
    let snapped = (percent + 2) / 5 * 5;
    snapped.clamp(UI_SCALE_MIN, UI_SCALE_MAX)
}

/// A usable zoom factor, or `None` for NaN, out of range or exactly 100% (not worth storing).
pub fn storable_zoom(factor: f64) -> Option<f64> {
    if !factor.is_finite() || !(SITE_ZOOM_MIN..=SITE_ZOOM_MAX).contains(&factor) {
        return None;
    }
    let rounded = (factor * 100.0).round() / 100.0;
    ((rounded - 1.0).abs() > f64::EPSILON).then_some(rounded)
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum ReadingFont {
    #[default]
    Serif,
    Sans,
    Mono,
}

/// How the text-only reading view looks. Sizes are plain numbers so the UI can offer steps.
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
#[serde(default)]
pub struct ReadingPrefs {
    pub font: ReadingFont,
    /// Text size in CSS pixels.
    pub size: u32,
    /// Line height in percent of the text size.
    pub spacing: u32,
    /// Column width in characters.
    pub width: u32,
}

impl Default for ReadingPrefs {
    fn default() -> Self {
        Self {
            font: ReadingFont::Serif,
            size: 19,
            spacing: 165,
            width: 66,
        }
    }
}

impl ReadingPrefs {
    pub fn sanitized(mut self) -> Self {
        self.size = self.size.clamp(14, 32);
        self.spacing = self.spacing.clamp(120, 220);
        self.width = self.width.clamp(40, 100);
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ui_scale_snaps_and_clamps() {
        assert_eq!(clamp_ui_scale(0), 90);
        assert_eq!(clamp_ui_scale(103), 105);
        assert_eq!(clamp_ui_scale(500), 130);
    }

    #[test]
    fn zoom_of_100_percent_is_not_stored() {
        assert_eq!(storable_zoom(1.0), None);
        assert_eq!(storable_zoom(f64::NAN), None);
        assert_eq!(storable_zoom(9.0), None);
        assert_eq!(storable_zoom(1.254), Some(1.25));
    }

    #[test]
    fn reading_prefs_are_clamped() {
        let p = ReadingPrefs {
            size: 1,
            spacing: 999,
            width: 0,
            ..Default::default()
        }
        .sanitized();
        assert_eq!((p.size, p.spacing, p.width), (14, 220, 40));
    }
}
