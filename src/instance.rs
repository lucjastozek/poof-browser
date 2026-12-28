//! One browser per user. A second launch (typically a link or file opened from another app,
//! once poof is the default browser) hands its address to the running browser and exits.
//!
//! The running browser listens on a loopback port and publishes the port and a random token
//! in `instance.json`. Only a message that starts with that token is accepted, so a web page
//! that happens to reach the port cannot open tabs.

use crate::UserEvent;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    path::Path,
    sync::OnceLock,
    time::{Duration, Instant},
};
use tao::event_loop::EventLoopProxy;

const LOCK_FILE: &str = "instance.json";
/// How long a launch waits for the running browser before deciding it is gone.
const FORWARD_TIMEOUT: Duration = Duration::from_millis(800);
/// How long, in total, the running browser waits for a client to finish its message.
const READ_TIMEOUT: Duration = Duration::from_secs(1);
/// A message is two short lines; anything longer is not ours.
const MAX_MESSAGE_BYTES: usize = 8192;

/// This process's token once it owns the lock, so only its own lock file is removed on exit.
static OWN_TOKEN: OnceLock<String> = OnceLock::new();

#[derive(Serialize, Deserialize)]
struct Lock {
    port: u16,
    token: String,
}

/// The outcome of starting up.
pub enum Claim {
    /// A running browser took the address; this process should exit.
    Forwarded,
    /// This process is the browser. The listener lets later launches reach it.
    Primary(Option<Listener>),
}

pub struct Listener {
    socket: TcpListener,
    token: String,
}

/// Hands `target` to the running browser, or becomes the running browser.
pub fn claim(root: &Path, target: Option<&str>) -> Claim {
    if let Some(lock) = read_lock(root) {
        if forward(&lock, target) {
            return Claim::Forwarded;
        }
    }
    match Listener::bind(root) {
        Ok(listener) => Claim::Primary(Some(listener)),
        Err(error) => {
            log::warn!("single-instance listener unavailable: {error}");
            Claim::Primary(None)
        }
    }
}

/// Removes the lock file when the browser closes.
pub fn release(root: &Path) {
    if let (Some(own), Some(lock)) = (OWN_TOKEN.get(), read_lock(root)) {
        if lock.token == *own {
            let _ = fs::remove_file(root.join(LOCK_FILE));
        }
    }
}

fn read_lock(root: &Path) -> Option<Lock> {
    let text = fs::read_to_string(root.join(LOCK_FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

/// Sends the address to the running browser; true when it acknowledged.
fn forward(lock: &Lock, target: Option<&str>) -> bool {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, lock.port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, FORWARD_TIMEOUT) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(FORWARD_TIMEOUT));
    let _ = stream.set_write_timeout(Some(FORWARD_TIMEOUT));
    allow_foreground_window();
    let message = format!("{}\n{}\n", lock.token, target.unwrap_or(""));
    if stream.write_all(message.as_bytes()).is_err() {
        return false;
    }
    let mut reply = String::new();
    BufReader::new(&stream).read_line(&mut reply).is_ok() && reply.trim() == "ok"
}

/// Lets the browser that receives the address bring its window to the front: Windows only
/// allows that for the process the user just interacted with, or one it hands the right to.
#[cfg(windows)]
fn allow_foreground_window() {
    use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};
    unsafe {
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

#[cfg(not(windows))]
fn allow_foreground_window() {}

impl Listener {
    fn bind(root: &Path) -> std::io::Result<Self> {
        let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = socket.local_addr()?.port();
        let token = crate::state::new_id();
        let lock = Lock {
            port,
            token: token.clone(),
        };
        fs::write(root.join(LOCK_FILE), serde_json::to_string(&lock)?)?;
        let _ = OWN_TOKEN.set(token.clone());
        Ok(Self { socket, token })
    }

    /// Starts accepting launches. The thread blocks in `accept`, so it costs nothing while idle.
    pub fn spawn(self, proxy: EventLoopProxy<UserEvent>) {
        let spawned = std::thread::Builder::new()
            .name("instance".into())
            .spawn(move || {
                for stream in self.socket.incoming().flatten() {
                    serve(stream, &self.token, &proxy);
                }
            });
        if let Err(error) = spawned {
            log::warn!("could not start the single-instance listener: {error}");
        }
    }
}

/// Reads one message; if it carries the right token, acknowledges it and wakes the browser.
fn serve(mut stream: TcpStream, token: &str, proxy: &EventLoopProxy<UserEvent>) {
    let _ = stream.set_write_timeout(Some(READ_TIMEOUT));
    let Some((sent_token, url)) = read_message(&stream, Instant::now() + READ_TIMEOUT) else {
        return;
    };
    if !same_secret(&sent_token, token) {
        return;
    }
    let url = (!url.is_empty()).then_some(url);
    let _ = stream.write_all(b"ok\n");
    let _ = proxy.send_event(UserEvent::External { url });
}

/// Reads the two lines of a message (token, address), giving up at `deadline` however slowly the
/// client sends. A per-read timeout would let a client that drips one byte at a time keep the
/// single listener thread busy, and real launches could no longer reach the browser.
fn read_message(stream: &TcpStream, deadline: Instant) -> Option<(String, String)> {
    let mut bytes = Vec::new();
    let mut chunk = [0u8; 512];
    let mut reader = stream;
    while bytes.iter().filter(|&&b| b == b'\n').count() < 2 {
        let left = deadline.checked_duration_since(Instant::now())?;
        if left.is_zero() || bytes.len() >= MAX_MESSAGE_BYTES {
            return None;
        }
        stream.set_read_timeout(Some(left)).ok()?;
        match reader.read(&mut chunk).ok()? {
            0 => return None,
            n => bytes.extend_from_slice(chunk.get(..n)?),
        }
    }
    let text = String::from_utf8_lossy(&bytes);
    let mut lines = text.splitn(3, '\n');
    let token = lines.next()?.trim_end().to_string();
    let url = lines.next()?.trim().to_string();
    Some((token, url))
}

/// Compares without stopping at the first difference.
fn same_secret(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |diff, (x, y)| diff | (x ^ y))
            == 0
}

mod target;
pub use target::startup_target;

#[cfg(test)]
mod tests;
