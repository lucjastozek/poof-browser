//! The Dev space: finds local dev servers, offers a space for them, and reloads its tabs when
//! the project's files change (opt-in, see `dev_watch.rs`).

use super::*;
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};

/// Ports of common dev servers (Next/Vite/CRA, Angular, Astro, Vite fallback, Python, generic).
const DEV_PORTS: [u16; 8] = [3000, 3001, 4200, 4321, 5173, 5174, 8000, 8080];
const PROBE_TIMEOUT: Duration = Duration::from_millis(250);
const DEV_SPACE_NAME: &str = "Dev";
const DEV_SPACE_COLOR: &str = "#56c876";

/// True when something on localhost:`port` answers like an HTTP server (a database or an SSH
/// port that happens to be open is not a dev server). Tries IPv4 and IPv6: current Node
/// servers often listen on `::1` only.
fn serves_http(port: u16) -> bool {
    [
        IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(Ipv6Addr::LOCALHOST),
    ]
    .into_iter()
    .any(|ip| {
        let Ok(mut stream) = TcpStream::connect_timeout(&SocketAddr::new(ip, port), PROBE_TIMEOUT)
        else {
            return false;
        };
        let _ = stream.set_read_timeout(Some(PROBE_TIMEOUT));
        let _ = stream.set_write_timeout(Some(PROBE_TIMEOUT));
        let mut head = [0u8; 5];
        stream
            .write_all(b"HEAD / HTTP/1.0\r\nHost: localhost\r\n\r\n")
            .is_ok()
            && stream.read_exact(&mut head).is_ok()
            && &head == b"HTTP/"
    })
}

impl Browser {
    fn dev_space_exists(&self) -> bool {
        self.p
            .dev_space
            .as_ref()
            .is_some_and(|id| self.p.spaces.iter().any(|s| &s.id == id))
    }

    /// Starts the file watcher and the first dev-server probe (called once at startup).
    pub fn start_dev_services(&mut self) {
        self.restart_dev_watch();
        self.probe_dev_servers();
    }

    /// Looks for dev servers on a short thread; a hit comes back as `UserEvent::DevServers`.
    /// Runs at startup and on the maintenance pass, and only while an offer could still be made.
    pub(super) fn probe_dev_servers(&self) {
        if self.p.dev_offer_dismissed || self.dev_space_exists() || self.dev_offer.is_some() {
            return;
        }
        let proxy = self.proxy.clone();
        std::thread::spawn(move || {
            let open: Vec<u16> = DEV_PORTS.into_iter().filter(|p| serves_http(*p)).collect();
            if !open.is_empty() {
                let _ = proxy.send_event(UserEvent::DevServers(open));
            }
        });
    }

    pub(super) fn on_dev_servers(&mut self, ports: Vec<u16>) {
        if self.p.dev_offer_dismissed || self.dev_space_exists() || self.dev_offer.is_some() {
            return;
        }
        self.call_sidebar("__devOffer", &json!({ "ports": ports }));
        self.dev_offer = Some(ports);
    }

    pub(super) fn answer_dev_offer(&mut self, accept: bool) {
        self.call_sidebar("__devOffer", &Value::Null);
        let ports = self.dev_offer.take().unwrap_or_default();
        if accept {
            self.create_dev_space(&ports);
        } else {
            self.p.dev_offer_dismissed = true;
            self.save();
        }
    }

    /// Creates the Dev space with a tab per running server and switches to it. An existing Dev
    /// space is only switched to.
    pub(super) fn create_dev_space(&mut self, ports: &[u16]) {
        if self.dev_space_exists() {
            if let Some(id) = self.p.dev_space.clone() {
                let _ = self.switch_space(&id);
            }
            return;
        }
        let space = NewSpace {
            name: DEV_SPACE_NAME.into(),
            icon: "code".into(),
            color: DEV_SPACE_COLOR.into(),
            profile_id: None,
            new_profile: None,
        };
        if let Err(error) = self.add_space(space) {
            log::warn!("could not create the Dev space: {error:#}");
            return;
        }
        self.p.dev_space = Some(self.p.current_space.clone());
        for port in ports {
            if let Err(error) = self.new_tab(&format!("http://localhost:{port}/")) {
                log::warn!("could not open the dev server tab: {error:#}");
            }
        }
        self.save();
        self.push_state();
    }

    /// Picks which space is the Dev space (reloads and the "dev server found" offer follow it).
    /// An id that is not a space clears the choice.
    pub(super) fn set_dev_space(&mut self, id: Option<String>) {
        let id = id.filter(|id| self.p.spaces.iter().any(|s| &s.id == id));
        if self.p.dev_space == id {
            return;
        }
        self.p.dev_space = id;
        if self.dev_space_exists() && self.dev_offer.take().is_some() {
            self.call_sidebar("__devOffer", &Value::Null);
        }
        self.save();
        self.push_state();
    }

    /// Saves the project folder, live-reload switch and preferred editor. A folder that does
    /// not exist is refused with a toast.
    pub(super) fn set_dev_project(&mut self, folder: String, reload: bool, editor: String) {
        let folder = folder.trim();
        if !folder.is_empty() && !Path::new(folder).is_dir() {
            self.toast("That folder doesn’t exist.");
            return;
        }
        self.p.project_folder = clip(folder, 500);
        self.p.dev_reload = reload && !folder.is_empty();
        if matches!(editor.as_str(), "vscode" | "cursor") {
            self.p.editor = editor;
        }
        self.save();
        self.restart_dev_watch();
        self.push_state();
    }

    /// (Re)starts the watcher to match the settings; dropping the old one stops it.
    pub(super) fn restart_dev_watch(&mut self) {
        self.dev_watch = None;
        if self.p.dev_reload && !self.p.project_folder.is_empty() {
            self.dev_watch =
                dev_watch::start(Path::new(&self.p.project_folder), self.proxy.clone());
        }
    }

    /// Reloads the Dev space's local tabs that have a page loaded.
    pub(super) fn on_dev_files_changed(&mut self) {
        let Some(space) = self.p.dev_space.clone() else {
            return;
        };
        for t in &self.tabs {
            if t.space_id.as_deref() == Some(space.as_str()) && is_dev_url(&t.url) {
                if let Some(wv) = t.webview.as_ref() {
                    let _ = wv.evaluate_script("location.reload()");
                }
            }
        }
    }
}
