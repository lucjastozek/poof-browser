//! The local document shown when WebView2 cannot complete a page navigation.

use super::*;
use crate::events::FailedNavigation;
use std::sync::atomic::Ordering;
use std::time::Duration;

/// How long a failed navigation is watched before its tab may show an error page. A failure that another
/// navigation follows at once (a redirect, a page reloading itself) is not an error to show. A download can be
/// reported a moment after its navigation fails, so that report is also awaited (see `on_navigation_settled`).
pub const SETTLE: Duration = Duration::from_millis(400);

const HTML: &str = include_str!("../../ui/error.html");
const CSS: &str = include_str!("../../ui/error.css");
const P5_JS: &str = include_str!("../../node_modules/p5/lib/p5.min.js");
const TRUCHET_ART: &str = include_str!("../../ui/error-art-truchet.js");
const TENEMENTS_ART: &str = include_str!("../../ui/error-art-tenements.js");
const BRICKS_ART: &str = include_str!("../../ui/error-art-bricks.js");
const JS: &str = include_str!("../../ui/error.js");

/// Builds the document-writing script with the failed navigation's real status and address.
pub(super) fn injection_script(
    web_error: i32,
    http_status: i32,
    failed_url: &str,
) -> anyhow::Result<String> {
    let error_code = if (400..600).contains(&http_status) {
        format!("HTTP {http_status}")
    } else {
        web_error_name(web_error).to_string()
    };
    let error_code = serde_json::to_string(&error_code)?;
    let art_seed = if (400..600).contains(&http_status) {
        http_status
    } else {
        web_error
    };
    let artwork = error_art(art_seed);
    let failed_url = serde_json::to_string(failed_url)?
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('&', "\\u0026");
    let script = JS
        .replace("/*ERROR_CODE*/", &error_code)
        .replace("/*WEB_ERROR*/", &web_error.to_string())
        .replace("/*HTTP_STATUS*/", &http_status.to_string())
        .replace("/*FAILED_URL*/", &failed_url);
    let document = HTML
        .replace("/*ERROR_STYLES*/", CSS)
        .replace("/*P5_SCRIPT*/", P5_JS)
        .replace("/*ERROR_ART*/", artwork)
        .replace("/*ERROR_SCRIPT*/", &script);
    let document = serde_json::to_string(&document)?;
    Ok(format!(
        "document.open();document.write({document});document.close();"
    ))
}

/// Picks one of the three sketches from the status code.
fn error_art(seed: i32) -> &'static str {
    match seed.rem_euclid(3) {
        0 => TRUCHET_ART,
        1 => TENEMENTS_ART,
        _ => BRICKS_ART,
    }
}

/// Maps WebView2 error statuses to their browser-facing names.
fn web_error_name(status: i32) -> &'static str {
    match status {
        1 => "ERR_CERT_COMMON_NAME_INVALID",
        2 => "ERR_CERT_DATE_INVALID",
        3 => "ERR_BAD_SSL_CLIENT_AUTH_CERT",
        4 => "ERR_CERT_REVOKED",
        5 => "ERR_CERT_INVALID",
        6 => "ERR_ADDRESS_UNREACHABLE",
        7 => "ERR_TIMED_OUT",
        8 => "ERR_INVALID_RESPONSE",
        9 => "ERR_CONNECTION_ABORTED",
        10 => "ERR_CONNECTION_RESET",
        11 => "ERR_INTERNET_DISCONNECTED",
        12 => "ERR_CONNECTION_REFUSED",
        13 => "ERR_NAME_NOT_RESOLVED",
        14 => "ERR_ABORTED",
        15 => "ERR_TOO_MANY_REDIRECTS",
        17 => "ERR_INVALID_AUTH_CREDENTIALS",
        18 => "ERR_PROXY_AUTH_REQUESTED",
        _ => "ERR_FAILED",
    }
}

impl Browser {
    /// Decides, once a failed navigation has settled, whether its tab shows the error page. The decision waits
    /// for the settle time and is made here, on the event loop, so it sees the tab's current state: a newer
    /// navigation, an expected failure (a page the user stopped) or a download that began after the navigation
    /// each mean the failure is not an error to show.
    pub(super) fn on_navigation_settled(&mut self, failed: FailedNavigation) {
        let newest = failed.latest.load(Ordering::Relaxed);
        if newest != 0 && newest != failed.navigation {
            log::debug!("no error page: a newer navigation started in the tab");
            return;
        }
        if quiet_failures::take_failure(&failed.tab, &failed.address) {
            log::debug!("no error page: the failure was expected");
            return;
        }
        if quiet_failures::download_follows_navigation(&failed.tab) {
            log::debug!("no error page: the navigation became a download");
            return;
        }
        match injection_script(failed.web_error, failed.http_status, &failed.address) {
            Ok(script) => self.show_error_page(&failed.tab, &script),
            Err(error) => log::warn!("building the navigation error page failed: {error:#}"),
        }
    }

    /// Shows the error page in a tab (see `on_navigation_settled`).
    pub(super) fn show_error_page(&self, tab: &str, script: &str) {
        let Some(wv) = self
            .tabs
            .iter()
            .find(|t| t.id == tab)
            .and_then(|t| t.webview.as_ref())
        else {
            return;
        };
        if let Err(error) = wv.evaluate_script(script) {
            log::warn!("showing the navigation error page failed: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_document_uses_http_status_and_original_navigation_url() {
        let script = injection_script(0, 404, "https://example.test/missing")
            .expect("static error page should serialize");

        assert!(script.contains("document.open();document.write("));
        assert!(script.contains("const errorCode = \\\"HTTP 404\\\";"));
        assert!(script.contains("https://example.test/missing"));
        assert!(script.contains("p5.js v1.11.3"));
        assert!(script.contains("function drawBricks(y, startX)"));
        assert!(script.contains("This page doesn't exist."));
        assert!(script.contains("poof<span>.</span>"));
        assert!(!script.contains("A few wandering arcs"));
    }

    #[test]
    fn unknown_network_status_uses_a_real_error_name_instead_of_zero() {
        let script = injection_script(13, 0, "https://example.test/")
            .expect("static error page should serialize");

        assert!(script.contains("const errorCode = \\\"ERR_NAME_NOT_RESOLVED\\\";"));
        assert!(!script.contains("const errorCode = 0;"));
    }

    #[test]
    fn error_codes_select_the_three_supplied_p5_sketches() {
        assert!(error_art(402).contains("function drawStroke"));
        assert!(error_art(403).contains("function drawMoon"));
        assert!(error_art(404).contains("function drawBricks(y, startX)"));
    }
}
