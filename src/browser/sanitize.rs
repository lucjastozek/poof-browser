//! Cleaning of untrusted text: addresses, colors, icon names and favicons.

use super::*;

/// Turns what the user typed into an address; plain text becomes a search with `engine`.
pub fn normalize(input: &str, engine: &str) -> String {
    let s = input.trim();
    if s.is_empty() {
        return "about:blank".into();
    }
    if matches!(s, "poof://pdf" | "poof:pdf" | "pdf://") {
        return pdf_viewer::home_url();
    }
    if let Ok(u) = url::Url::parse(s) {
        if matches!(u.scheme(), "http" | "https") || s == "about:blank" {
            return s.to_string();
        }
        // An extension's own page (its popup or options), opened from its pinned icon or menu: addressed with
        // the ID WebView2 gave the extension.
        if u.scheme() == "chrome-extension"
            && u.host_str()
                .is_some_and(crate::extensions::store::is_extension_id)
        {
            return crate::extensions::with_real_id(s);
        }
    }
    if !s.contains(char::is_whitespace) {
        if s.starts_with("localhost") || s.starts_with("127.0.0.1") {
            return format!("http://{s}");
        }
        if s.contains('.') {
            return format!("https://{s}");
        }
    }
    search::search_url(engine, s)
}

/// Whether two addresses are on the same origin (scheme, host and port). Local files count as
/// one origin; addresses with no origin (`about:`, `data:`) only match themselves, fragment aside.
pub(super) fn same_origin(a: &str, b: &str) -> bool {
    let (Ok(a), Ok(b)) = (url::Url::parse(a), url::Url::parse(b)) else {
        return false;
    };
    if a.scheme() == "file" && b.scheme() == "file" {
        return true;
    }
    let (origin_a, origin_b) = (a.origin(), b.origin());
    if origin_a.is_tuple() {
        return origin_a == origin_b;
    }
    let bare = |url: &url::Url| {
        let mut url = url.clone();
        url.set_fragment(None);
        url
    };
    bare(&a) == bare(&b)
}

pub(super) fn ok_url(s: &str, max: usize, allow_data: bool) -> bool {
    s.len() <= max
        && (s.starts_with("http://")
            || s.starts_with("https://")
            || (allow_data && s.starts_with("data:image/")))
}

/// An address handed over by another launch of the browser: a web link or a local file.
pub(super) fn ok_external_url(s: &str) -> bool {
    let s = s.trim();
    s.len() <= EXTERNAL_URL_MAX
        && [("http://", 7), ("https://", 8), ("file://", 7)]
            .iter()
            .any(|(scheme, len)| {
                s.len() > *len
                    && s.get(..*len)
                        .is_some_and(|head| head.eq_ignore_ascii_case(scheme))
            })
}

pub(super) fn clip(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

pub(super) fn ok_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

pub(super) fn clean_icon(s: &str) -> String {
    if valid_icon(s) {
        s.to_string()
    } else {
        "house".into()
    }
}

/// Keeps the last usable icon when WebView2 reports a transient empty result.
pub(super) fn update_favicon(current: &mut Option<String>, incoming: Option<String>) -> bool {
    let Some(favicon) = incoming.filter(|value| ok_url(value, FAVICON_MAX, true)) else {
        return false;
    };
    if current.as_deref() == Some(favicon.as_str()) {
        return false;
    }
    *current = Some(favicon);
    true
}

pub(super) fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_same_origin_may_describe_a_page() {
        assert!(same_origin("https://a.com/x", "https://a.com/y?z#f"));
        assert!(same_origin("file:///C:/a.html", "file:///C:/b/c.html#x"));
        assert!(same_origin("about:blank", "about:blank#x"));
        assert!(!same_origin("https://evil.com/", "https://bank.com/login"));
        assert!(!same_origin("https://a.com/", "http://a.com/"));
        assert!(!same_origin("https://a.com/", "https://a.com:8443/"));
        assert!(!same_origin("https://a.com/", "https://sub.a.com/"));
        assert!(!same_origin("https://a.com/", "about:blank"));
        assert!(!same_origin("https://a.com/", "not a url"));
    }

    #[test]
    fn external_addresses_are_links_or_local_files_only() {
        assert!(ok_external_url("https://example.com/a"));
        assert!(ok_external_url("HTTP://example.com"));
        assert!(ok_external_url("file:///C:/docs/a.html"));
        assert!(!ok_external_url("javascript:alert(1)"));
        assert!(!ok_external_url("data:text/html,<p>"));
        assert!(!ok_external_url("https://"));
        assert!(!ok_external_url(&format!(
            "https://x/{}",
            "a".repeat(EXTERNAL_URL_MAX)
        )));
    }
}

#[cfg(test)]
mod extension_address_tests {
    use super::*;

    const ID: &str = "abcdefghijklmnopabcdefghijklmnop";

    #[test]
    fn an_installed_extensions_own_page_is_kept_as_it_is() {
        let popup = format!("chrome-extension://{ID}/popup.html");
        assert_eq!(normalize(&popup, "ecosia"), popup);
        let options = format!("chrome-extension://{ID}/options.html?tab=1");
        assert_eq!(normalize(&options, "ecosia"), options);
    }

    #[test]
    fn an_extensions_page_uses_the_id_webview2_gave_it() {
        let folder = "ponmlkjihgfedcbaponmlkjihgfedcba";
        let real = "abcdefghijklmnopabcdefghijklmnop";
        crate::extensions::record_id(folder, real);
        assert_eq!(
            normalize(&format!("chrome-extension://{folder}/popup.html"), "ecosia"),
            format!("chrome-extension://{real}/popup.html")
        );
    }

    #[test]
    fn other_extension_addresses_are_not_opened_as_pages() {
        // Not an extension ID: it becomes a web address, as any text with a dot would.
        let other = normalize("chrome-extension://not-an-id/popup.html", "ecosia");
        assert!(other.starts_with("https://"), "{other}");
    }

    #[test]
    fn web_addresses_and_searches_are_unchanged() {
        assert_eq!(
            normalize("https://example.com/a", "ecosia"),
            "https://example.com/a"
        );
        assert_eq!(
            normalize("how to", "ecosia"),
            "https://www.ecosia.org/search?q=how+to"
        );
    }
}
