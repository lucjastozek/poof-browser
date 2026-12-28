//! Finds the project folder behind a localhost page, from its source addresses or the program that
//! listens on its port. System tools are slow, so detection runs on a thread, never the UI's.

use super::source::shown;
use super::*;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MARKERS: &[&str] = &[
    "package.json",
    "pyproject.toml",
    "requirements.txt",
    "go.mod",
    "Cargo.toml",
    "composer.json",
    "Gemfile",
    "pom.xml",
    "build.gradle",
    "deno.json",
    ".git",
];
/// How many parent programs to look at (`npm` starts `node` starts the server).
const CHAIN_MAX: usize = 6;
const LEVELS_MAX: usize = 8;
const TOOL_SECONDS: u64 = 8;

fn absolute_like(text: &str) -> bool {
    let b = text.as_bytes();
    let drive =
        b.len() > 2 && b[0].is_ascii_alphabetic() && b[1] == b':' && matches!(b[2], b'\\' | b'/');
    drive || text.starts_with('/') || text.starts_with("\\\\")
}

/// The absolute paths a command line mentions, quoted or not, written with `/` or `\`.
pub(super) fn paths_in(command_line: &str) -> Vec<String> {
    let mut tokens: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    for c in command_line.chars() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => current.push(c),
            None if c == '"' || c == '\'' => quote = Some(c),
            None if c.is_whitespace() => {
                if !current.is_empty() {
                    tokens.push(std::mem::take(&mut current));
                }
            }
            None => current.push(c),
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    let mut out: Vec<String> = Vec::new();
    for token in tokens {
        let value = token.split_once('=').map_or(token.as_str(), |(_, v)| v);
        for candidate in [token.as_str(), value] {
            if absolute_like(candidate) && !out.iter().any(|known| known == candidate) {
                out.push(candidate.to_string());
            }
        }
    }
    out
}

/// The project folder a path belongs to, or `None`: the part before `node_modules`, else the
/// nearest folder up from the path that holds a project file.
pub(super) fn project_root(path: &str) -> Option<PathBuf> {
    let normalized = path.replace('\\', "/");
    let cut = match normalized.find("/node_modules/") {
        Some(at) => &normalized[..at],
        None => normalized.as_str(),
    };
    let mut dir = PathBuf::from(cut);
    if dir.is_file() {
        dir.pop();
    }
    for _ in 0..LEVELS_MAX {
        if dir.parent().is_none() {
            break;
        }
        if dir.is_dir() && MARKERS.iter().any(|m| dir.join(m).exists()) {
            return dir.canonicalize().ok();
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

/// Runs a tool and returns what it printed; gives up (and stops it) after a few seconds.
fn run(command: &mut Command) -> Option<String> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + Duration::from_secs(TOOL_SECONDS);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(40)),
            _ => {
                let _ = child.kill();
                return None;
            }
        }
    }
    let mut text = String::new();
    std::io::Read::read_to_string(&mut child.stdout.take()?, &mut text).ok()?;
    Some(text)
}

/// Paths that point into the project of whatever listens on `port` (most direct first).
#[cfg(windows)]
fn listener_paths(port: u16) -> Vec<String> {
    use std::os::windows::process::CommandExt;
    let script = format!(
        "$p=(Get-NetTCPConnection -LocalPort {port} -State Listen -ErrorAction SilentlyContinue | \
         Select-Object -First 1).OwningProcess; $n=0; \
         while($p -and $n -lt {CHAIN_MAX}){{ \
         $c=Get-CimInstance Win32_Process -Filter \"ProcessId=$p\" -ErrorAction SilentlyContinue; \
         if(-not $c){{break}}; $c.CommandLine; $p=$c.ParentProcessId; $n++ }}"
    );
    let mut command = Command::new("powershell");
    command
        .args(["-NoProfile", "-NonInteractive", "-Command", script.as_str()])
        .creation_flags(0x0800_0000);
    run(&mut command)
        .map(|out| out.lines().flat_map(paths_in).collect())
        .unwrap_or_default()
}

#[cfg(not(windows))]
fn listener_paths(port: u16) -> Vec<String> {
    let target = format!("-iTCP:{port}");
    let listing = run(Command::new("lsof").args(["-nP", target.as_str(), "-sTCP:LISTEN", "-Fp"]));
    let pids: Vec<String> = listing
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.strip_prefix('p').map(str::to_string))
        .filter(|p| p.bytes().all(|b| b.is_ascii_digit()))
        .take(CHAIN_MAX)
        .collect();
    let mut out = Vec::new();
    for pid in pids {
        let cwd = run(Command::new("lsof").args(["-a", "-p", pid.as_str(), "-d", "cwd", "-Fn"]));
        out.extend(
            cwd.unwrap_or_default()
                .lines()
                .filter_map(|l| l.strip_prefix('n').map(str::to_string)),
        );
    }
    out
}

/// The project folder of the page on `port`, from a source address (`sheets`) or from the
/// program listening there.
pub(super) fn detect(port: u16, sheets: &[String]) -> Option<PathBuf> {
    use super::super::editor::{source_path, SourcePath};
    for address in sheets {
        if let Some(SourcePath::Absolute(file)) = source_path(address) {
            if let Some(root) = project_root(&file.to_string_lossy()) {
                return Some(root);
            }
        }
    }
    listener_paths(port).iter().find_map(|p| project_root(p))
}

/// True for `localhost`, `127.0.0.1` and `[::1]` pages: the only ones whose code can be written.
fn is_local_url(address: &str) -> bool {
    url::Url::parse(address)
        .ok()
        .filter(|u| matches!(u.scheme(), "http" | "https"))
        .and_then(|u| u.host_str().map(str::to_string))
        .is_some_and(|host| matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]"))
}

impl Browser {
    /// The address of the page DevTools is attached to.
    pub(super) fn devtools_page_url(&self) -> Option<String> {
        let id = self.devtools_tab.as_deref()?;
        self.tabs.iter().find(|t| t.id == id).map(|t| t.url.clone())
    }

    /// The port of that page, when it is a localhost page.
    pub(super) fn devtools_local_port(&self) -> Option<u16> {
        let address = self.devtools_page_url()?;
        if !is_local_url(&address) {
            return None;
        }
        url::Url::parse(&address).ok()?.port_or_known_default()
    }

    /// Folders that may hold the page's source, best first, each with where it came from: the
    /// one set in Settings, then the one found running on the page's port.
    pub(super) fn project_roots(&self, port: u16) -> Vec<(String, String)> {
        let mut roots = Vec::new();
        if !self.p.project_folder.is_empty() {
            roots.push((
                self.p.project_folder.clone(),
                "set in Settings > Developer".to_string(),
            ));
        }
        if let Some(found) = self.devtools_source.detected.get(&port) {
            let folder = found.to_string_lossy().into_owned();
            roots.push((
                folder,
                format!("found from the program listening on port {port}"),
            ));
        }
        roots
    }

    fn tell_project(&self, folder: &Path) {
        let text = shown(&folder.to_string_lossy());
        let name = text.rsplit('/').next().unwrap_or("").to_string();
        self.source_reply("project", &json!({ "folder": text, "name": name }));
    }

    /// The panel asks which project runs on the page's port. The answer comes later, from a
    /// short thread (it starts system tools), as `UserEvent::DevProject`.
    pub(super) fn devtools_detect(&mut self, sheets: Vec<String>) {
        let Some(port) = self.devtools_local_port() else {
            return;
        };
        if let Some(found) = self.devtools_source.detected.get(&port).cloned() {
            return self.tell_project(&found);
        }
        if self.devtools_source.detecting {
            return;
        }
        self.devtools_source.detecting = true;
        let sheets: Vec<String> = sheets
            .into_iter()
            .filter(|s| s.len() <= 500)
            .take(40)
            .collect();
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let folder = detect(port, &sheets);
            let _ = proxy.send_event(UserEvent::DevProject { port, folder });
        });
    }

    pub(in crate::browser) fn on_dev_project(&mut self, port: u16, folder: Option<PathBuf>) {
        self.devtools_source.detecting = false;
        match folder {
            Some(found) => {
                self.devtools_source.detected.insert(port, found.clone());
                if self.devtools_local_port() == Some(port) {
                    self.tell_project(&found);
                }
            }
            None => self.source_reply("project", &json!({ "folder": null })),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_paths_in_windows_and_unix_command_lines() {
        let win = r#""C:\Program Files\nodejs\node.exe" "C:\code\my app\node_modules\vite\bin\vite.js" --port 5173"#;
        let paths = paths_in(win);
        assert!(paths.contains(&r"C:\Program Files\nodejs\node.exe".to_string()));
        assert!(paths.contains(&r"C:\code\my app\node_modules\vite\bin\vite.js".to_string()));
        assert!(!paths.iter().any(|p| p == "--port"));
        let unix = "/usr/bin/node /home/me/app/node_modules/.bin/next dev --root=/home/me/app";
        let paths = paths_in(unix);
        assert!(paths.contains(&"/home/me/app/node_modules/.bin/next".to_string()));
        assert!(paths.contains(&"/home/me/app".to_string()));
    }

    #[test]
    fn the_project_is_the_part_before_node_modules_or_the_nearest_marker() {
        let base = std::env::temp_dir().join(format!("poof-project-{}", crate::state::new_id()));
        let app = base.join("app");
        fs::create_dir_all(app.join("node_modules/vite/bin")).unwrap();
        fs::create_dir_all(app.join("src/components")).unwrap();
        fs::write(app.join("package.json"), "{}").unwrap();
        let via_modules =
            project_root(&app.join("node_modules/vite/bin/vite.js").to_string_lossy());
        let via_source = project_root(&app.join("src/components/Form.css").to_string_lossy());
        let nowhere = project_root(&base.to_string_lossy());
        let canonical = app.canonicalize().unwrap();
        let _ = fs::remove_dir_all(&base);
        assert_eq!(via_modules, Some(canonical.clone()));
        assert_eq!(via_source, Some(canonical));
        assert_eq!(nowhere, None);
    }

    #[test]
    fn only_local_pages_can_be_written() {
        assert!(is_local_url("http://localhost:5173/signup"));
        assert!(is_local_url("http://127.0.0.1:3000/"));
        assert!(is_local_url("http://[::1]:8080/"));
        assert!(!is_local_url("https://example.com/"));
        assert!(!is_local_url("http://localhost.evil.com/"));
        assert!(!is_local_url("file:///etc/passwd"));
    }
}
