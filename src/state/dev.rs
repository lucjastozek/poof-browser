//! Developer preferences stored per site: network throttling, user agent, cookies and storage,
//! plus saved presets of those. Everything here is typed by the user, so it is cleaned on load.

use serde::{Deserialize, Serialize};
#[cfg(windows)]
use serde_json::{json, Value};

pub const SITE_OVERRIDES_MAX: usize = 100;
pub const OVERRIDE_PRESETS_MAX: usize = 20;
/// Cookies and storage items per site.
const ITEMS_MAX: usize = 10;
const TEXT_MAX: usize = 500;
const UA_MAX: usize = 300;
const NAME_MAX: usize = 100;

/// Network speed applied to a site's page through the DevTools protocol.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Throttle {
    #[default]
    #[serde(rename = "off")]
    Off,
    #[serde(rename = "fast3g")]
    Fast3g,
    #[serde(rename = "slow3g")]
    Slow3g,
    #[serde(rename = "offline")]
    Offline,
}

impl Throttle {
    /// Parameters of `Network.emulateNetworkConditions` (throughput in bytes per second, -1 = unlimited).
    #[cfg(windows)]
    pub fn conditions(self) -> Value {
        let (offline, latency, down, up) = match self {
            Throttle::Off => (false, 0, -1, -1),
            Throttle::Fast3g => (false, 150, 200_000, 93_750),
            Throttle::Slow3g => (false, 400, 50_000, 50_000),
            Throttle::Offline => (true, 0, 0, 0),
        };
        json!({
            "offline": offline,
            "latency": latency,
            "downloadThroughput": down,
            "uploadThroughput": up,
        })
    }
}

/// A cookie (`name`, `value`) or a localStorage item (key in `name`).
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug, Default)]
pub struct NameValue {
    pub name: String,
    pub value: String,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug, Default)]
#[serde(default)]
pub struct SiteOverride {
    pub throttle: Throttle,
    /// Empty keeps the browser's own user agent.
    pub user_agent: String,
    pub cookies: Vec<NameValue>,
    pub storage: Vec<NameValue>,
}

fn clean_text(s: &str, max: usize) -> String {
    s.chars()
        .filter(|c| !c.is_control())
        .take(max)
        .collect::<String>()
        .trim()
        .to_string()
}

fn clean_pairs(items: Vec<NameValue>, cookie: bool) -> Vec<NameValue> {
    items
        .into_iter()
        .filter_map(|NameValue { name, value }| {
            let name = clean_text(&name, NAME_MAX);
            let value = clean_text(&value, TEXT_MAX);
            let bad_name =
                cookie && name.contains(|c: char| c.is_whitespace() || ";=,".contains(c));
            let bad_value = cookie && value.contains(';');
            (!name.is_empty() && !bad_name && !bad_value).then_some(NameValue { name, value })
        })
        .take(ITEMS_MAX)
        .collect()
}

impl SiteOverride {
    /// The override with its text cleaned, or `None` when it changes nothing.
    pub fn cleaned(mut self) -> Option<Self> {
        self.user_agent = clean_text(&self.user_agent, UA_MAX);
        self.cookies = clean_pairs(self.cookies, true);
        self.storage = clean_pairs(self.storage, false);
        (self != Self::default()).then_some(self)
    }

    /// Whether the page must be loaded again for the override to show.
    #[cfg(windows)]
    pub fn affects_load(&self) -> bool {
        !self.user_agent.is_empty() || !self.cookies.is_empty() || !self.storage.is_empty()
    }
}

/// A named throttle + user agent combination, applied to the site being edited.
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug, Default)]
#[serde(default)]
pub struct OverridePreset {
    pub name: String,
    pub throttle: Throttle,
    pub user_agent: String,
}

impl OverridePreset {
    pub fn cleaned(mut self) -> Option<Self> {
        self.name = clean_text(&self.name, 40);
        self.user_agent = clean_text(&self.user_agent, UA_MAX);
        (!self.name.is_empty()).then_some(self)
    }
}

/// The key a site is stored under: lower case, no `www.`.
pub fn clean_host(host: &str) -> Option<String> {
    let host = host.trim().to_lowercase();
    let host = host.trim_start_matches("www.");
    let ok = !host.is_empty()
        && host.len() <= 100
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-:[]".contains(c));
    ok.then(|| host.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_override_is_dropped() {
        assert!(SiteOverride::default().cleaned().is_none());
    }

    #[test]
    fn bad_cookies_are_removed() {
        let o = SiteOverride {
            cookies: vec![
                NameValue {
                    name: "a b".into(),
                    value: "1".into(),
                },
                NameValue {
                    name: "ok".into(),
                    value: "x;y".into(),
                },
                NameValue {
                    name: "good".into(),
                    value: "1".into(),
                },
            ],
            ..Default::default()
        };
        assert_eq!(o.cleaned().unwrap().cookies.len(), 1);
    }

    #[test]
    fn hosts_are_normalised() {
        assert_eq!(clean_host(" WWW.Example.com "), Some("example.com".into()));
        assert_eq!(clean_host("a/b"), None);
    }
}
