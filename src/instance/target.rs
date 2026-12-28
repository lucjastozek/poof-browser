//! Command-line arguments that name a link or a file to open.

use std::path::Path;

/// The address or file this launch was asked to open, from the command line.
pub fn startup_target() -> Option<String> {
    std::env::args_os()
        .skip(1)
        .filter_map(|arg| arg.into_string().ok())
        .find_map(|arg| target_from_arg(&arg))
}

/// A link (`http`, `https`, `file`) or the path of an existing file, as an address.
/// Flags and anything else are ignored.
pub fn target_from_arg(arg: &str) -> Option<String> {
    let arg = arg.trim().trim_matches('"');
    if arg.is_empty() || arg.starts_with('-') {
        return None;
    }
    let lower = arg.to_ascii_lowercase();
    if ["http://", "https://", "file:"]
        .iter()
        .any(|scheme| lower.starts_with(scheme))
    {
        return Some(arg.to_string());
    }
    let path = Path::new(arg);
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir().ok()?.join(path)
    };
    if !absolute.is_file() {
        return None;
    }
    url::Url::from_file_path(&absolute)
        .ok()
        .map(|address| address.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn links_pass_through_and_flags_are_ignored() {
        assert_eq!(
            target_from_arg("https://example.com/a?b=1").as_deref(),
            Some("https://example.com/a?b=1")
        );
        assert_eq!(
            target_from_arg("\"HTTP://Example.com\"").as_deref(),
            Some("HTTP://Example.com")
        );
        assert_eq!(target_from_arg("--new-window"), None);
        assert_eq!(target_from_arg("-x"), None);
        assert_eq!(target_from_arg(""), None);
        assert_eq!(target_from_arg("example.com"), None);
        assert_eq!(target_from_arg("javascript:alert(1)"), None);
    }

    #[test]
    fn existing_files_become_file_addresses() {
        let file = std::env::temp_dir().join(format!("poof-open-{}.html", crate::state::new_id()));
        fs::write(&file, "<p>x</p>").unwrap();
        let address = target_from_arg(&file.to_string_lossy()).unwrap();
        assert!(address.starts_with("file:///"));
        assert!(address.ends_with(".html"));
        let _ = fs::remove_file(&file);
        assert_eq!(target_from_arg(&file.to_string_lossy()), None);
    }
}
