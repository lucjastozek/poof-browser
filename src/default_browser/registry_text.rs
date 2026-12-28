//! The Windows registration, as text: a `.reg` file for `reg import`, and parsers for the
//! output of `reg query`. Pure, so it is tested on every platform.

use super::APP_NAME;
use std::path::Path;

/// Identifier of the document/URL handler class (the "ProgId") poof registers. Windows keeps one
/// per name for the whole user, so a `cargo run` build uses its own: a registration that points at
/// the dev executable would send every link to it.
pub const PROG_ID: &str = if cfg!(debug_assertions) {
    "PoofDevHTML"
} else {
    "PoofHTML"
};
/// Key under `HKCU\Software\Clients\StartMenuInternet` that lists poof as a browser (per build,
/// for the same reason as `PROG_ID`).
pub const CLIENT_KEY: &str = if cfg!(debug_assertions) {
    "PoofDev"
} else {
    "Poof"
};

/// File types poof offers to open.
const FILE_TYPES: &[&str] = &[".htm", ".html", ".xhtml", ".pdf"];
/// Link schemes poof offers to open.
const URL_SCHEMES: &[&str] = &["http", "https"];

/// A value in a `.reg` file: quotes and backslashes escaped.
fn quoted(value: &str) -> String {
    format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
}

/// The command line Windows runs to open a link or file: `"poof.exe" "%1"`.
pub fn open_command(exe: &Path) -> String {
    format!("\"{}\" \"%1\"", exe.display())
}

/// The complete registration. Everything lives under HKEY_CURRENT_USER, so no administrator
/// rights are needed.
pub fn reg_file(exe: &Path) -> String {
    let exe_text = exe.display().to_string();
    let icon = format!("{exe_text},0");
    let class = format!(r"HKEY_CURRENT_USER\Software\Classes\{PROG_ID}");
    let client = format!(r"HKEY_CURRENT_USER\Software\Clients\StartMenuInternet\{CLIENT_KEY}");
    let capabilities = format!(r"{client}\Capabilities");

    let mut out = String::from("Windows Registry Editor Version 5.00\r\n\r\n");
    push_handler_class(&mut out, &class, exe, &icon);
    push_client(&mut out, &client, &capabilities, &exe_text, &icon);
    out
}

fn push_handler_class(out: &mut String, class: &str, exe: &Path, icon: &str) {
    push_section(
        out,
        class,
        &[
            ("", format!("{APP_NAME} document")),
            ("FriendlyTypeName", format!("{APP_NAME} document")),
        ],
    );
    push_section(
        out,
        &format!(r"{class}\Application"),
        &[
            ("ApplicationName", APP_NAME.into()),
            ("ApplicationIcon", icon.into()),
            ("ApplicationDescription", "A calm, fast web browser".into()),
        ],
    );
    push_section(out, &format!(r"{class}\DefaultIcon"), &[("", icon.into())]);
    push_section(
        out,
        &format!(r"{class}\shell\open\command"),
        &[("", open_command(exe))],
    );
}

fn push_client(out: &mut String, client: &str, capabilities: &str, exe_text: &str, icon: &str) {
    push_section(out, client, &[("", APP_NAME.into())]);
    push_section(
        out,
        capabilities,
        &[
            ("ApplicationName", APP_NAME.into()),
            ("ApplicationDescription", "A calm, fast web browser".into()),
            ("ApplicationIcon", icon.into()),
        ],
    );
    push_section(
        out,
        &format!(r"{capabilities}\FileAssociations"),
        &associations(FILE_TYPES),
    );
    push_section(
        out,
        &format!(r"{capabilities}\URLAssociations"),
        &associations(URL_SCHEMES),
    );
    push_section(
        out,
        &format!(r"{capabilities}\StartMenu"),
        &[("StartMenuInternet", CLIENT_KEY.into())],
    );
    push_section(out, &format!(r"{client}\DefaultIcon"), &[("", icon.into())]);
    push_section(
        out,
        &format!(r"{client}\shell\open\command"),
        &[("", format!("\"{exe_text}\""))],
    );
    push_section(
        out,
        r"HKEY_CURRENT_USER\Software\RegisteredApplications",
        &[(
            APP_NAME,
            format!(r"Software\Clients\StartMenuInternet\{CLIENT_KEY}\Capabilities"),
        )],
    );
}

/// Appends one `.reg` key with its values. An empty name is the key's default value (`@`).
fn push_section(out: &mut String, path: &str, values: &[(&str, String)]) {
    out.push_str(&format!("[{path}]\r\n"));
    for (name, value) in values {
        let name = if name.is_empty() {
            "@".to_string()
        } else {
            quoted(name)
        };
        out.push_str(&format!("{name}={}\r\n", quoted(value)));
    }
    out.push_str("\r\n");
}

fn associations<'a>(types: &[&'a str]) -> Vec<(&'a str, String)> {
    types.iter().map(|t| (*t, PROG_ID.to_string())).collect()
}

/// A `.reg` file must be UTF-16 with a byte-order mark to carry non-ASCII paths.
pub fn utf16_le_with_bom(text: &str) -> Vec<u8> {
    let mut bytes = vec![0xFF, 0xFE];
    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes
}

/// Whether a command line such as `"C:\...\poof.exe" "%1"` starts the given executable. Windows
/// paths are compared without case, and the closing quote makes `poof.exe.old` a different file.
pub fn command_starts_with_exe(command: &str, exe: &Path) -> bool {
    let wanted = format!("\"{}\"", exe.display()).to_lowercase();
    command.trim_start().to_lowercase().starts_with(&wanted)
}

/// The data of the named value in `reg query` output (`name  REG_SZ  data`).
pub fn query_value<'a>(output: &'a str, name: &str) -> Option<&'a str> {
    output.lines().find_map(|line| {
        let line = line.trim();
        let rest = line.strip_prefix(name)?.trim_start();
        let data = rest.strip_prefix("REG_SZ")?;
        Some(data.trim())
    })
}

/// The command a `reg query ... /ve` output holds for the default value.
pub fn query_default_value(output: &str) -> Option<&str> {
    query_value(output, "(Default)").filter(|v| !v.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registration_covers_links_and_files() {
        let text = reg_file(Path::new(r"C:\Apps\poof\poof.exe"));
        assert!(text.starts_with("Windows Registry Editor Version 5.00\r\n"));
        assert!(text.contains(&format!("\"https\"=\"{PROG_ID}\"")));
        assert!(text.contains(&format!("\".html\"=\"{PROG_ID}\"")));
        assert!(text.contains(r#"@="\"C:\\Apps\\poof\\poof.exe\" \"%1\"""#));
        assert!(text.contains(r"[HKEY_CURRENT_USER\Software\RegisteredApplications]"));
        let capabilities =
            format!(r"Software\\Clients\\StartMenuInternet\\{CLIENT_KEY}\\Capabilities");
        assert!(text.contains(&format!("\"{APP_NAME}\"=\"{capabilities}\"")));
    }

    #[test]
    fn a_command_must_start_this_executable() {
        let exe = Path::new(r"C:\Apps\Poof\poof.exe");
        assert!(command_starts_with_exe(&open_command(exe), exe));
        assert!(command_starts_with_exe(
            r#""c:\apps\poof\POOF.EXE" "%1""#,
            exe
        ));
        assert!(!command_starts_with_exe(
            r#""C:\proj\target\debug\poof-dev.exe" "%1""#,
            exe
        ));
        assert!(!command_starts_with_exe(
            r#""C:\Apps\Poof\poof.exe.old" "%1""#,
            exe
        ));
        assert!(!command_starts_with_exe("", exe));
    }

    #[test]
    fn values_are_escaped() {
        assert_eq!(quoted(r#"a\b"c"#), r#""a\\b\"c""#);
    }

    #[test]
    fn utf16_has_a_bom_and_keeps_unicode() {
        let bytes = utf16_le_with_bom("aé");
        assert_eq!(&bytes[..2], &[0xFF, 0xFE]);
        assert_eq!(&bytes[2..], &[b'a', 0, 0xE9, 0]);
    }

    #[test]
    fn query_output_is_parsed() {
        let out = "\r\nHKEY_CURRENT_USER\\x\\UserChoice\r\n    ProgId    REG_SZ    PoofHTML\r\n    Hash    REG_SZ    abc=\r\n";
        assert_eq!(query_value(out, "ProgId"), Some("PoofHTML"));
        assert_eq!(query_value(out, "Missing"), None);
        let cmd = "HKEY_CURRENT_USER\\k\r\n    (Default)    REG_SZ    \"C:\\Program Files\\poof.exe\"\r\n";
        assert_eq!(
            query_default_value(cmd),
            Some("\"C:\\Program Files\\poof.exe\"")
        );
        assert_eq!(query_default_value("    (Default)    REG_SZ    \r\n"), None);
    }
}
