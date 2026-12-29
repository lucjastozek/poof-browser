//! Navigation failures that get no error page, and why. Two kinds come up in normal browsing:
//!
//! - A download. A link to a file becomes a download, and WebView2 reports the navigation that became it as a
//!   failed page. The browser notes when each tab starts a navigation and when it starts a download. A failure of
//!   the tab's newest navigation whose download began after that navigation is the download's, not an error.
//!   Nothing expires: the times are compared, so an old download cannot hide a later failure.
//! - A page the user stopped. `expect_failure` says the tab's next failure is expected; it is used once.
//!
//! `quiet_reason` judges a completed navigation from what WebView2 reported and the address alone. The caller then
//! asks the tab's expectations (`take_failure`) and its downloads (`download_follows_navigation`), once the
//! navigation has settled, because a download may be reported just after the failure.

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// The most expectations kept. Old ones are dropped first; a page load in the tab drops its own (see `forget`).
const MAX_EXPECTED: usize = 32;

/// How long an expectation waits for its failure. An unmet expectation must not hide a real error later.
const EXPECT_WINDOW: Duration = Duration::from_secs(10);

/// The most tabs whose navigation and download times are kept. The oldest entry goes first.
const MAX_CLOCKS: usize = 256;

/// WebView2's web error status for a connection that was aborted (ERR_CONNECTION_ABORTED; see error_page.rs).
pub const WEB_ERROR_CONNECTION_ABORTED: i32 = 9;

/// WebView2's web error status for a navigation that was cancelled (ERR_ABORTED).
pub const WEB_ERROR_OPERATION_CANCELED: i32 = 14;

/// Extensions of files that browsers download rather than show. Images, text, JSON, SVG, PDF and media are shown
/// by the browser, so a failure of one of those is a real error and gets its page.
const FILE_EXTENSIONS: &[&str] = &[
    "zip", "rar", "7z", "gz", "tar", "exe", "msi", "dmg", "iso", "apk", "doc", "docx", "xls",
    "xlsx", "ppt", "pptx", "csv",
];

struct Expected {
    tab: String,
    /// The address the failure is for, or None for any address in the tab.
    url: Option<String>,
    /// When the expectation was made.
    at: Instant,
}

static EXPECTED: Mutex<Vec<Expected>> = Mutex::new(Vec::new());

/// When a tab last started a navigation and last started a download.
struct Clock {
    tab: String,
    navigation: Option<Instant>,
    download: Option<Instant>,
}

static CLOCKS: Mutex<Vec<Clock>> = Mutex::new(Vec::new());

/// What WebView2 reported when a top-level navigation completed.
pub struct Completion {
    /// WebView2's `IsSuccess`.
    pub succeeded: bool,
    /// WebView2's web error status (0 when unknown).
    pub web_error: i32,
    /// The HTTP status of the response, or 0 when there was none.
    pub http_status: i32,
}

/// Why a completed navigation gets no error page, judged from what WebView2 reported and the address. `None` means
/// the navigation is a candidate for one, and the caller's expectations and downloads still decide.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn quiet_reason(completion: &Completion, address: &str) -> Option<&'static str> {
    let http_error = (400..600).contains(&completion.http_status);
    // An HTTP error status gets the error page even when WebView2 reports the response as a success.
    if !http_error && (completion.succeeded || completion.http_status != 0) {
        return Some("the page loaded");
    }
    if completion.web_error == WEB_ERROR_OPERATION_CANCELED {
        return Some("the navigation was cancelled");
    }
    if !is_page_address(address) {
        return Some("the address is not a web or file address");
    }
    if completion.web_error == WEB_ERROR_CONNECTION_ABORTED && is_file_address(address) {
        return Some("the address is a file link");
    }
    None
}

/// Web and file addresses can show an error page. Other schemes (`mailto:`, app links, the built-in PDF viewer)
/// are handed to other programs or shown by their own pages, so a failure there is not the page's error.
fn is_page_address(address: &str) -> bool {
    match address.split_once(':') {
        Some((scheme, _)) => matches!(
            scheme.to_ascii_lowercase().as_str(),
            "http" | "https" | "file"
        ),
        None => true,
    }
}

/// The address without query, fragment or trailing slash, in lower case, so a file link and its
/// page compare equal.
fn bare(address: &str) -> String {
    address
        .split(['?', '#'])
        .next()
        .unwrap_or_default()
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

/// Whether an address links to a file that downloads: its path ends in one of `FILE_EXTENSIONS`, or it asks for a
/// download (a `download` or `dl` query key, or a `download` path segment). Host names do not count, so
/// `downloads.example.com` is an ordinary site.
pub fn is_file_address(address: &str) -> bool {
    let lower = address.to_ascii_lowercase();
    let rest = lower
        .split_once("://")
        .map_or(lower.as_str(), |(_, rest)| rest);
    let without_fragment = rest.split('#').next().unwrap_or_default();
    let (location, query) = without_fragment
        .split_once('?')
        .unwrap_or((without_fragment, ""));
    let path = location.split_once('/').map_or("", |(_, path)| path);

    let last = path.rsplit('/').next().unwrap_or_default();
    let by_extension = match last.rsplit_once('.') {
        Some((name, ext)) => {
            !name.is_empty()
                && ext.chars().all(|c| c.is_ascii_alphanumeric())
                && FILE_EXTENSIONS.contains(&ext)
        }
        None => false,
    };
    // Some links carry a second `?` (`...&utm_content=x?download`), so the query is split on both separators.
    let by_request = path
        .split('/')
        .any(|segment| segment == "download" || segment == "downloads")
        || query
            .split(['&', '?'])
            .any(|pair| matches!(pair.split('=').next(), Some("download" | "dl")));
    by_extension || by_request
}

/// Notes that the next failed navigation in `tab` (for `url`, or any address) is expected.
pub fn expect_failure(tab: &str, url: Option<&str>) {
    let Ok(mut expected) = EXPECTED.lock() else {
        return;
    };
    expected.push(Expected {
        tab: tab.to_string(),
        url: url.map(str::to_string),
        at: Instant::now(),
    });
    if expected.len() > MAX_EXPECTED {
        expected.remove(0);
    }
}

/// Whether a failed navigation in `tab` to `failed_url` was expected. Using an expectation consumes
/// it; one older than `EXPECT_WINDOW` no longer counts.
pub fn take_failure(tab: &str, failed_url: &str) -> bool {
    take_failure_at(tab, failed_url, Instant::now())
}

fn take_failure_at(tab: &str, failed_url: &str, now: Instant) -> bool {
    let Ok(mut expected) = EXPECTED.lock() else {
        return false;
    };
    expected.retain(|e| now.saturating_duration_since(e.at) <= EXPECT_WINDOW);
    let Some(at) = expected
        .iter()
        .position(|e| e.tab == tab && e.url.as_deref().is_none_or(|u| bare(u) == bare(failed_url)))
    else {
        return false;
    };
    expected.remove(at);
    true
}

/// Drops the expectations of a tab that starts loading a page: they were about the page before it.
/// Download and navigation times are kept: a download can begin before the page it interrupts is loaded.
pub fn forget(tab: &str) {
    if let Ok(mut expected) = EXPECTED.lock() {
        expected.retain(|e| e.tab != tab);
    }
}

/// Notes that `tab` started a navigation now.
pub fn note_navigation(tab: &str) {
    note_at(tab, Instant::now(), false);
}

/// Notes that `tab` started a download now.
pub fn note_download(tab: &str) {
    note_at(tab, Instant::now(), true);
}

fn note_at(tab: &str, at: Instant, download: bool) {
    let Ok(mut clocks) = CLOCKS.lock() else {
        return;
    };
    let index = match clocks.iter().position(|c| c.tab == tab) {
        Some(index) => index,
        None => {
            if clocks.len() >= MAX_CLOCKS {
                clocks.remove(0);
            }
            clocks.push(Clock {
                tab: tab.to_string(),
                navigation: None,
                download: None,
            });
            clocks.len() - 1
        }
    };
    let clock = &mut clocks[index];
    if download {
        clock.download = Some(at);
    } else {
        clock.navigation = Some(at);
    }
}

/// Whether `tab`'s latest download began at or after its latest navigation. Asked about the tab's newest
/// navigation, so a download that began earlier (an in-page download, say) does not hide a later failure.
pub fn download_follows_navigation(tab: &str) -> bool {
    let Ok(clocks) = CLOCKS.lock() else {
        return false;
    };
    clocks
        .iter()
        .find(|c| c.tab == tab)
        .is_some_and(|c| match (c.navigation, c.download) {
            (_, None) => false,
            (None, Some(_)) => true,
            (Some(navigation), Some(download)) => download >= navigation,
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    // Tests run in parallel and share the stores: each uses its own tab names.

    fn completion(succeeded: bool, web_error: i32, http_status: i32) -> Completion {
        Completion {
            succeeded,
            web_error,
            http_status,
        }
    }

    #[test]
    fn a_file_link_s_failure_is_expected_for_its_address_only() {
        let page = "https://upload.example/commons/7/74/photo.jpg?utm_source=x";
        expect_failure("q-file", Some(page));
        assert!(take_failure(
            "q-file",
            "https://upload.example/commons/7/74/photo.jpg?download"
        ));
        assert!(
            !take_failure("q-file", page),
            "used up by the first failure"
        );
    }

    #[test]
    fn another_address_or_tab_is_not_expected() {
        expect_failure("q-other", Some("https://a.example/file.zip"));
        assert!(!take_failure("q-other", "https://b.example/page.html"));
        assert!(!take_failure("q-elsewhere", "https://a.example/file.zip"));
        assert!(take_failure("q-other", "https://a.example/file.zip"));
    }

    #[test]
    fn a_stopped_page_s_failure_is_expected_whatever_the_address() {
        expect_failure("q-stop", None);
        assert!(take_failure("q-stop", "https://anything.example/"));
    }

    #[test]
    fn a_link_to_a_file_is_recognised_by_its_extension_or_download_request() {
        assert!(is_file_address(
            "https://upload.wikimedia.org/wikipedia/commons/e/ec/Regeringen_Kristersson_II.jpg?utm_source=sv.wikipedia.org&utm_campaign=imageinfo&utm_content=original?download"
        ));
        assert!(is_file_address("https://example.com/files/report.pdf?dl=1"));
        assert!(is_file_address("https://example.com/get?download=1"));
        assert!(is_file_address("https://example.com/download/42"));
        assert!(is_file_address("https://example.com/files/archive.ZIP"));
    }

    #[test]
    fn a_page_the_browser_shows_or_a_host_name_is_not_a_file() {
        // Images, text, JSON, SVG and PDF are displayed, so their failure is a real error.
        assert!(!is_file_address("https://example.com/Photo.JPG"));
        assert!(!is_file_address("https://api.example.com/v1/data.json"));
        assert!(!is_file_address("https://example.com/notes.txt"));
        assert!(!is_file_address("https://example.com/icon.svg"));
        assert!(!is_file_address("https://downloads.example.com/"));
        assert!(!is_file_address("https://www.downloadhub.org/article"));
        assert!(!is_file_address("https://example.com/get?id=5"));
    }

    #[test]
    fn an_ordinary_page_is_not_a_file() {
        assert!(!is_file_address("https://example.com/"));
        assert!(!is_file_address("https://example.com/article.html"));
        assert!(!is_file_address("https://api.example.com/v1.0/search"));
        assert!(!is_file_address("https://example.com/.jpg"));
    }

    #[test]
    fn an_expectation_that_waited_too_long_no_longer_hides_a_failure() {
        expect_failure("q-late", None);
        let later = Instant::now() + EXPECT_WINDOW * 2;
        assert!(!take_failure_at("q-late", "https://late.example/", later));
    }

    #[test]
    fn a_new_page_load_forgets_what_was_expected_before_it() {
        expect_failure("q-new", None);
        forget("q-new");
        assert!(!take_failure("q-new", "https://fresh.example/"));
    }

    #[test]
    fn a_download_that_follows_the_navigation_explains_its_failure() {
        let start = Instant::now();
        note_at("q-dl-after", start, false);
        note_at("q-dl-after", start + Duration::from_millis(5), true);
        assert!(download_follows_navigation("q-dl-after"));
    }

    #[test]
    fn a_download_that_came_before_the_navigation_does_not_hide_its_failure() {
        let start = Instant::now();
        note_at("q-dl-before", start, true);
        note_at("q-dl-before", start + Duration::from_millis(5), false);
        assert!(!download_follows_navigation("q-dl-before"));
    }

    #[test]
    fn a_download_without_a_navigation_counts_and_a_tab_without_either_does_not() {
        note_at("q-dl-only", Instant::now(), true);
        assert!(download_follows_navigation("q-dl-only"));
        note_at("q-nav-only", Instant::now(), false);
        assert!(!download_follows_navigation("q-nav-only"));
        assert!(!download_follows_navigation("q-never-seen"));
    }

    #[test]
    fn a_download_is_not_cleared_by_a_page_load_starting() {
        let start = Instant::now();
        note_at("q-dl-kept", start, false);
        note_at("q-dl-kept", start + Duration::from_millis(5), true);
        forget("q-dl-kept");
        assert!(download_follows_navigation("q-dl-kept"));
    }

    #[test]
    fn a_load_failure_with_a_loaded_or_cancelled_page_gets_no_error_page() {
        assert!(quiet_reason(&completion(true, 0, 0), "https://e.test/").is_some());
        assert!(quiet_reason(&completion(false, 14, 0), "https://e.test/").is_some());
        assert!(quiet_reason(&completion(false, 0, 204), "https://e.test/").is_some());
    }

    #[test]
    fn an_http_error_status_is_a_candidate_even_when_webview2_reports_success() {
        assert!(quiet_reason(&completion(true, 0, 404), "https://e.test/").is_none());
        assert!(quiet_reason(&completion(false, 0, 503), "https://e.test/").is_none());
    }

    #[test]
    fn a_network_failure_of_a_web_page_is_a_candidate() {
        assert!(quiet_reason(&completion(false, 13, 0), "https://e.test/").is_none());
        assert!(quiet_reason(&completion(false, 5, 0), "https://e.test/").is_none());
    }

    #[test]
    fn an_aborted_file_link_is_quiet_but_an_aborted_page_is_not() {
        assert!(quiet_reason(&completion(false, 9, 0), "https://e.test/report.zip").is_some());
        assert!(quiet_reason(&completion(false, 9, 0), "https://e.test/page").is_none());
        assert!(quiet_reason(&completion(false, 9, 0), "https://e.test/data.json").is_none());
    }

    #[test]
    fn other_schemes_get_no_error_page() {
        assert!(quiet_reason(&completion(false, 0, 0), "zoommtg://join?confno=1").is_some());
        assert!(quiet_reason(&completion(false, 0, 0), "poofpdf://localhost/viewer").is_some());
        assert!(quiet_reason(&completion(false, 13, 0), "file:///C:/missing.html").is_none());
        assert!(quiet_reason(&completion(false, 13, 0), "").is_none());
    }
}
