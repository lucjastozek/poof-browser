//! Per-site overrides (throttling, user agent, cookies, storage) and "clear site data".
//!
//! They are applied through the DevTools protocol, which WebView2 exposes on Windows only.
//! An override is applied when a tab's WebView is created and when the tab moves to another
//! host; leaving an overridden host resets it. A page that must load again to show the change
//! is reloaded once.

use super::*;
use crate::state::{clean_host, NameValue, OVERRIDE_PRESETS_MAX, SITE_OVERRIDES_MAX};

impl Browser {
    /// Brings the tab's emulation in line with the override of its current site.
    pub(super) fn apply_site_override(&mut self, tab: &str, reload: bool) {
        let applied = {
            let Some(t) = self.tabs.iter().find(|t| t.id == tab) else {
                return;
            };
            let Some(wv) = t.webview.as_ref() else {
                return;
            };
            let host = display_host(t);
            let want = self.p.site_overrides.get(&host);
            let key =
                want.map(|o| format!("{host}|{}", serde_json::to_string(o).unwrap_or_default()));
            let current = self.override_applied.get(tab);
            if key.as_ref() == current {
                return;
            }
            match want {
                Some(o) => run_override(wv, &t.url, o, reload),
                None if current.is_some() => reset_override(wv, reload),
                None => {}
            }
            key
        };
        match applied {
            Some(key) => self.override_applied.insert(tab.to_string(), key),
            None => self.override_applied.remove(tab),
        };
    }

    pub(super) fn set_site_override(&mut self, host: &str, value: SiteOverride) {
        let Some(host) = clean_host(host) else {
            return;
        };
        match value.cleaned() {
            Some(o) => {
                if !self.p.site_overrides.contains_key(&host)
                    && self.p.site_overrides.len() >= SITE_OVERRIDES_MAX
                {
                    self.toast("Too many sites have overrides. Remove one first.");
                    return;
                }
                self.p.site_overrides.insert(host.clone(), o);
            }
            None => {
                self.p.site_overrides.remove(&host);
            }
        }
        let ids: Vec<String> = self
            .tabs
            .iter()
            .filter(|t| t.webview.is_some() && display_host(t) == host)
            .map(|t| t.id.clone())
            .collect();
        for id in ids {
            self.apply_site_override(&id, true);
        }
        self.save();
        self.push_state();
    }

    pub(super) fn set_override_presets(&mut self, presets: Vec<OverridePreset>) {
        self.p.override_presets = presets
            .into_iter()
            .filter_map(OverridePreset::cleaned)
            .take(OVERRIDE_PRESETS_MAX)
            .collect();
        self.save();
        self.push_state();
    }

    /// Forgets forgotten tabs' bookkeeping (called from the maintenance pass).
    pub(super) fn prune_override_state(&mut self) {
        let tabs = &self.tabs;
        self.override_applied
            .retain(|id, _| tabs.iter().any(|t| &t.id == id));
    }

    /// Removes cookies, storage and cache of the tab's site, then reloads it.
    pub(super) fn clear_site_data_and_reload(&mut self, id: Option<&str>) {
        let Some(tab) = id
            .map(str::to_string)
            .or_else(|| self.visible.clone())
            .and_then(|id| self.tabs.iter().find(|t| t.id == id))
        else {
            return;
        };
        let Some(origin) = http_origin(&tab.url) else {
            self.toast("Open a website first.");
            return;
        };
        let Some(wv) = tab.webview.as_ref() else {
            return;
        };
        clear_origin(wv, &origin);
        let host = display_host(tab);
        self.toast(&format!("Cleared site data for {host}"));
    }
}

fn http_origin(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    matches!(parsed.scheme(), "http" | "https").then(|| parsed.origin().ascii_serialization())
}

#[cfg(windows)]
fn core_of(wv: &WebView) -> Option<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2> {
    unsafe { wv.controller().CoreWebView2().ok() }
}

#[cfg(windows)]
fn send(
    core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    method: &str,
    params: Value,
) {
    cdp(core, method, params.to_string(), |_| {});
}

/// `localStorage.setItem` for one item, with both strings safely quoted.
fn storage_script(item: &NameValue) -> String {
    let key = serde_json::to_string(&item.name).unwrap_or_default();
    let value = serde_json::to_string(&item.value).unwrap_or_default();
    format!("try{{localStorage.setItem({key},{value})}}catch(e){{}}")
}

#[cfg(windows)]
fn run_override(wv: &WebView, url: &str, o: &SiteOverride, reload: bool) {
    let Some(core) = core_of(wv) else { return };
    send(&core, "Network.enable", json!({}));
    send(
        &core,
        "Network.emulateNetworkConditions",
        o.throttle.conditions(),
    );
    send(
        &core,
        "Emulation.setUserAgentOverride",
        json!({ "userAgent": o.user_agent }),
    );
    if http_origin(url).is_some() {
        for c in &o.cookies {
            send(
                &core,
                "Network.setCookie",
                json!({ "name": c.name, "value": c.value, "url": url }),
            );
        }
    }
    for item in &o.storage {
        send(
            &core,
            "Runtime.evaluate",
            json!({ "expression": storage_script(item) }),
        );
    }
    if reload && o.affects_load() {
        send(&core, "Page.reload", json!({}));
    }
}

#[cfg(windows)]
fn reset_override(wv: &WebView, reload: bool) {
    let Some(core) = core_of(wv) else { return };
    send(
        &core,
        "Network.emulateNetworkConditions",
        crate::state::Throttle::Off.conditions(),
    );
    send(
        &core,
        "Emulation.setUserAgentOverride",
        json!({ "userAgent": "" }),
    );
    send(&core, "Network.disable", json!({}));
    if reload {
        send(&core, "Page.reload", json!({}));
    }
}

#[cfg(windows)]
fn clear_origin(wv: &WebView, origin: &str) {
    let Some(core) = core_of(wv) else { return };
    send(
        &core,
        "Storage.clearDataForOrigin",
        json!({ "origin": origin, "storageTypes": "all" }),
    );
    send(&core, "Page.reload", json!({ "ignoreCache": true }));
}

#[cfg(not(windows))]
fn run_override(_wv: &WebView, _url: &str, _o: &SiteOverride, _reload: bool) {
    log::info!("site overrides need WebView2 and are ignored on this platform");
}

#[cfg(not(windows))]
fn reset_override(_wv: &WebView, _reload: bool) {}

/// Without the DevTools protocol only what the page itself may clear is cleared.
#[cfg(not(windows))]
fn clear_origin(wv: &WebView, _origin: &str) {
    let _ = wv.evaluate_script(
        "try{localStorage.clear();sessionStorage.clear()}catch(e){}location.reload()",
    );
}
