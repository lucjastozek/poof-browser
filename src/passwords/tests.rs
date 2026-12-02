//! Tests for the password store: encryption at rest, offers and never-save.

use super::*;
use std::sync::{Arc, Mutex};

/// A credential store held in memory, shared so a test can "restart" with the same key.
#[derive(Clone, Default)]
struct MemoryKeys(Arc<Mutex<Option<Vec<u8>>>>);

impl KeyProvider for MemoryKeys {
    fn get(&self) -> Result<Option<Vec<u8>>> {
        Ok(self.0.lock().unwrap().clone())
    }
    fn set(&self, key: &[u8]) -> Result<()> {
        *self.0.lock().unwrap() = Some(key.to_vec());
        Ok(())
    }
}

fn temp_vault() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("poof-pw-test-{}", crate::state::new_id()));
    fs::create_dir_all(&dir).unwrap();
    dir.join("passwords.vault")
}

fn store(path: &Path, keys: &MemoryKeys) -> PasswordStore {
    PasswordStore::with_provider(path.to_path_buf(), Box::new(keys.clone()))
}

const SITE: &str = "https://example.com";

#[test]
fn saved_logins_survive_a_restart() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    store(&path, &keys)
        .save("p", SITE, "ann", "s3cret")
        .unwrap();

    let mut reopened = store(&path, &keys);
    assert!(reopened.has_credentials("p", SITE));
    assert!(!reopened.has_credentials("p", "https://other.com"));
    let found = reopened.credentials_for("p", SITE).unwrap();
    assert_eq!(
        (found[0].username.as_str(), found[0].password.as_str()),
        ("ann", "s3cret")
    );
}

#[test]
fn imported_logins_are_saved_once_and_keep_local_passwords() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    let mut s = store(&path, &keys);
    s.save("p", SITE, "ann", "mine").unwrap();
    let login = |user: &str, pw: &str| NewLogin {
        profile_id: "p".into(),
        origin: SITE.into(),
        username: user.into(),
        password: pw.into(),
    };
    let counts = s
        .import_logins(vec![login("ann", "theirs"), login("bob", "pw")])
        .unwrap();
    assert_eq!(
        counts,
        ImportCounts {
            added: 1,
            already_saved: 1,
            rejected: 0
        }
    );
    let mut reopened = store(&path, &keys);
    let found = reopened.credentials_for("p", SITE).unwrap();
    assert_eq!(found.len(), 2);
    assert!(found
        .iter()
        .any(|c| c.username == "ann" && c.password == "mine"));
}

#[test]
fn the_file_on_disk_contains_no_plaintext() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    store(&path, &keys)
        .save("p", SITE, "ann", "s3cret-passw0rd")
        .unwrap();
    let bytes = fs::read(&path).unwrap();
    for needle in ["s3cret-passw0rd", "ann", "example.com"] {
        assert!(
            !bytes.windows(needle.len()).any(|w| w == needle.as_bytes()),
            "{needle}"
        );
    }
}

#[test]
fn a_missing_key_never_overwrites_an_existing_vault() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    store(&path, &keys).save("p", SITE, "ann", "pw").unwrap();
    let before = fs::read(&path).unwrap();

    let mut lost_key = store(&path, &MemoryKeys::default());
    assert!(lost_key.save("p", SITE, "bob", "pw2").is_err());
    assert!(lost_key.list("p").is_err());
    assert_eq!(fs::read(&path).unwrap(), before);
}

#[test]
fn a_damaged_vault_is_refused_not_replaced() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    store(&path, &keys).save("p", SITE, "ann", "pw").unwrap();
    let mut bytes = fs::read(&path).unwrap();
    let last = bytes.len() - 1;
    bytes[last] ^= 0xFF;
    fs::write(&path, &bytes).unwrap();

    let mut s = store(&path, &keys);
    assert!(s.save("p", SITE, "bob", "pw2").is_err());
    assert_eq!(fs::read(&path).unwrap(), bytes);
}

#[test]
fn untouched_store_creates_no_file_and_no_key() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    let mut s = store(&path, &keys);
    assert!(!s.has_credentials("p", SITE));
    assert!(s.list("p").unwrap().is_empty());
    assert!(!path.exists());
    assert!(keys.get().unwrap().is_none());
}

#[test]
fn delete_and_never_save_persist() {
    let (path, keys) = (temp_vault(), MemoryKeys::default());
    let mut s = store(&path, &keys);
    s.save("p", SITE, "ann", "pw").unwrap();
    s.never_save("p", "https://bank.com").unwrap();
    let id = s.list("p").unwrap()[0].id.clone();
    assert!(s.delete(&id).unwrap());

    let mut reopened = store(&path, &keys);
    assert!(!reopened.has_credentials("p", SITE));
    assert_eq!(
        reopened.offer("p", "https://bank.com", "a", "b").unwrap(),
        Offer::Skip
    );
}
