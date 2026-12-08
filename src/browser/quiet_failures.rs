//! Navigation failures the browser expects, so it does not show an error page for them. Two come up in normal
//! browsing: a link to a file (the navigation becomes a download and WebView2 reports it as a failed page), and a
//! page the user stopped. A failure is expected only for a tab that was told to expect one, and only once.

use std::sync::Mutex;

/// The most expectations kept. Old ones are dropped first; a page load in the tab drops its own (see `forget`).
const MAX_EXPECTED: usize = 32;

struct Expected {
    tab: String,
    /// The address the failure is for, or None for any address in the tab.
    url: Option<String>,
}

static EXPECTED: Mutex<Vec<Expected>> = Mutex::new(Vec::new());

/// The address without its query or fragment, in lower case: a download's and its page's addresses are compared
/// without the parts that a site adds to a file link.
fn bare(address: &str) -> String {
    address
        .split(['?', '#'])
        .next()
        .unwrap_or_default()
        .trim_end_matches('/')
        .to_ascii_lowercase()
}

/// WebView2's web error status for a connection that was aborted (ERR_CONNECTION_ABORTED; see error_page.rs).
pub const WEB_ERROR_CONNECTION_ABORTED: i32 = 9;

/// Extensions of files a page links to. Following such a link downloads the file.
const FILE_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "tif", "tiff", "avif", "heic", "pdf", "zip",
    "rar", "7z", "gz", "tar", "exe", "msi", "dmg", "iso", "apk", "mp3", "wav", "ogg", "flac",
    "mp4", "webm", "mkv", "mov", "avi", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv", "txt",
    "json", "xml",
];

/// Whether an address is a link to a file (by its extension, or by a `download` in it): a navigation to one
/// becomes a download, which WebView2 reports as a connection that was aborted.
pub fn is_file_address(address: &str) -> bool {
    let lower = address.to_ascii_lowercase();
    if lower.contains("download") {
        return true;
    }
    let path = lower.split(['?', '#']).next().unwrap_or_default();
    let last = path.rsplit('/').next().unwrap_or_default();
    match last.rsplit_once('.') {
        Some((name, ext)) => {
            !name.is_empty()
                && ext.chars().all(|c| c.is_ascii_alphanumeric())
                && FILE_EXTENSIONS.contains(&ext)
        }
        None => false,
    }
}

/// Notes that the next failed navigation in `tab` (for `url`, or any address) is expected.
pub fn expect_failure(tab: &str, url: Option<&str>) {
    let Ok(mut expected) = EXPECTED.lock() else {
        return;
    };
    expected.push(Expected {
        tab: tab.to_string(),
        url: url.map(str::to_string),
    });
    if expected.len() > MAX_EXPECTED {
        expected.remove(0);
    }
}

/// Whether a failed navigation in `tab` to `failed_url` was expected. An expectation is used up by this.
pub fn take_failure(tab: &str, failed_url: &str) -> bool {
    let Ok(mut expected) = EXPECTED.lock() else {
        return false;
    };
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
pub fn forget(tab: &str) {
    if let Ok(mut expected) = EXPECTED.lock() {
        expected.retain(|e| e.tab != tab);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Tests run in parallel and share the store: each uses its own tab names.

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
    fn a_link_to_a_file_is_recognised_by_its_extension_or_download() {
        assert!(is_file_address(
            "https://upload.wikimedia.org/wikipedia/commons/e/ec/Regeringen_Kristersson_II.jpg?utm_source=sv.wikipedia.org&utm_campaign=imageinfo&utm_content=original?download"
        ));
        assert!(is_file_address("https://example.com/Photo.JPG"));
        assert!(is_file_address("https://example.com/files/report.pdf?dl=1"));
        assert!(is_file_address("https://example.com/get?download=1"));
    }

    #[test]
    fn an_ordinary_page_is_not_a_file() {
        assert!(!is_file_address("https://example.com/"));
        assert!(!is_file_address("https://example.com/article.html"));
        assert!(!is_file_address("https://api.example.com/v1.0/search"));
        assert!(!is_file_address("https://example.com/.jpg"));
    }

    #[test]
    fn a_new_page_load_forgets_what_was_expected_before_it() {
        expect_failure("q-new", None);
        forget("q-new");
        assert!(!take_failure("q-new", "https://fresh.example/"));
    }
}
