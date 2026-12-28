//! Tests for the single-instance protocol.

use super::*;

#[test]
fn a_client_that_drips_bytes_is_cut_off_at_the_deadline() {
    let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = socket.local_addr().unwrap().port();
    let dripper = std::thread::spawn(move || {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        for _ in 0..40 {
            if stream.write_all(b"x").is_err() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    });
    let (stream, _) = socket.accept().unwrap();
    let started = Instant::now();
    let message = read_message(&stream, started + Duration::from_millis(300));
    assert!(message.is_none());
    assert!(started.elapsed() < Duration::from_millis(900));
    drop(stream);
    dripper.join().unwrap();
}

#[test]
fn a_complete_message_is_read_in_full() {
    let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
    let port = socket.local_addr().unwrap().port();
    let client = std::thread::spawn(move || {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        stream
            .write_all(b"secret\r\nhttps://example.com/a\n")
            .unwrap();
    });
    let (stream, _) = socket.accept().unwrap();
    let message = read_message(&stream, Instant::now() + Duration::from_secs(2));
    client.join().unwrap();
    assert_eq!(
        message,
        Some(("secret".to_string(), "https://example.com/a".to_string()))
    );
}

#[test]
fn secrets_must_match_exactly() {
    assert!(same_secret("abc", "abc"));
    assert!(!same_secret("abc", "abd"));
    assert!(!same_secret("abc", "ab"));
}

#[test]
fn a_launch_reaches_the_running_browser_only_with_its_token() {
    let root = std::env::temp_dir().join(format!("poof-inst-{}", crate::state::new_id()));
    fs::create_dir_all(&root).unwrap();
    let listener = Listener::bind(&root).unwrap();
    let lock = read_lock(&root).unwrap();
    let socket = listener.socket.try_clone().unwrap();
    let token = listener.token.clone();
    // Answer exactly one client without needing an event loop.
    let server = std::thread::spawn(move || {
        let (mut stream, _) = socket.accept().unwrap();
        let mut lines = BufReader::new(&stream);
        let (mut t, mut u) = (String::new(), String::new());
        lines.read_line(&mut t).unwrap();
        lines.read_line(&mut u).unwrap();
        if same_secret(t.trim_end(), &token) {
            stream.write_all(b"ok\n").unwrap();
        }
        u.trim().to_string()
    });
    assert!(forward(&lock, Some("https://example.com/")));
    assert_eq!(server.join().unwrap(), "https://example.com/");
    let _ = fs::remove_dir_all(&root);
}
