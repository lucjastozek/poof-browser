//! Takes the picture of a region through the DevTools protocol (WebView2 on Windows).

use super::capture::Region;
use super::*;

#[cfg(windows)]
use base64::Engine;

#[cfg(windows)]
fn decode_shot(reply: Option<String>) -> Option<Vec<u8>> {
    let value: Value = serde_json::from_str(&reply?).ok()?;
    base64::engine::general_purpose::STANDARD
        .decode(value["data"].as_str()?)
        .ok()
}

/// Takes the picture. With a `preset` the page is first laid out at that screen size and put
/// back afterwards, so a phone or browser frame looks the same in any window.
#[cfg(windows)]
pub(super) fn capture_region(
    wv: &WebView,
    r: Region,
    preset: Option<(f64, f64)>,
    proxy: &EventLoopProxy<UserEvent>,
) -> bool {
    let Ok(core) = (unsafe { wv.controller().CoreWebView2() }) else {
        return false;
    };
    let shot = json!({
        "format": "png",
        "captureBeyondViewport": true,
        "fromSurface": true,
        "clip": { "x": r.x, "y": r.y, "width": r.w, "height": r.h, "scale": r.dpr },
    })
    .to_string();
    let proxy = proxy.clone();
    let Some((w, h)) = preset else {
        return cdp(&core, "Page.captureScreenshot", shot, move |reply| {
            let _ = proxy.send_event(UserEvent::CaptureDone(decode_shot(reply)));
        });
    };
    let size = json!({
        "width": w, "height": h, "deviceScaleFactor": r.dpr, "mobile": false,
    })
    .to_string();
    let next = core.clone();
    cdp(
        &core,
        "Emulation.setDeviceMetricsOverride",
        size,
        move |ok| {
            if ok.is_none() {
                let _ = proxy.send_event(UserEvent::CaptureDone(None));
                return;
            }
            let restore = next.clone();
            let done = proxy.clone();
            let sent = cdp(&next, "Page.captureScreenshot", shot, move |reply| {
                let png = decode_shot(reply);
                let finish = done.clone();
                let cleared = cdp(
                    &restore,
                    "Emulation.clearDeviceMetricsOverride",
                    "{}".into(),
                    move |_| {
                        let _ = finish.send_event(UserEvent::CaptureDone(png));
                    },
                );
                if !cleared {
                    let _ = done.send_event(UserEvent::CaptureDone(None));
                }
            });
            if !sent {
                let _ = proxy.send_event(UserEvent::CaptureDone(None));
            }
        },
    )
}

#[cfg(not(windows))]
pub(super) fn capture_region(
    _wv: &WebView,
    _r: Region,
    _preset: Option<(f64, f64)>,
    _proxy: &EventLoopProxy<UserEvent>,
) -> bool {
    false
}
