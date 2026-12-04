use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;

use termly_core::SecretStore;

const SERVICE: &str = "Termly";

/// Passwords in the OS keychain (Windows Credential Manager / macOS Keychain).
///
/// Which keys exist is remembered in an index file next to the hosts, holding
/// key names only. On macOS every keychain read can ask for the login
/// password, so listing hosts must not read the keychain to learn which ones
/// have a saved password.
pub struct KeychainSecrets {
    index_path: PathBuf,
    index: Mutex<HashMap<String, bool>>,
}

impl KeychainSecrets {
    pub fn open(index_path: PathBuf) -> Self {
        let index = std::fs::read(&index_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self {
            index_path,
            index: Mutex::new(index),
        }
    }

    fn known(&self, key: &str) -> Option<bool> {
        self.lock().get(key).copied()
    }

    fn remember(&self, key: &str, exists: bool) {
        let mut index = self.lock();
        if index.insert(key.to_owned(), exists) == Some(exists) {
            return;
        }
        match serde_json::to_vec_pretty(&*index) {
            Ok(json) => {
                if let Err(e) = std::fs::write(&self.index_path, json) {
                    eprintln!("termly: could not save the secrets index: {e}");
                }
            }
            Err(e) => eprintln!("termly: could not encode the secrets index: {e}"),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, bool>> {
        self.index.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl SecretStore for KeychainSecrets {
    fn get(&self, key: &str) -> Option<String> {
        if self.known(key) == Some(false) {
            return None;
        }
        let value = keychain::get(key);
        self.remember(key, value.is_some());
        value
    }

    fn set(&self, key: &str, value: Option<&str>) -> Result<(), String> {
        if value.is_none() && self.known(key) == Some(false) {
            return Ok(());
        }
        keychain::set(key, value)?;
        self.remember(key, value.is_some());
        Ok(())
    }

    fn has(&self, key: &str) -> bool {
        match self.known(key) {
            Some(exists) => exists,
            // Saved before the index existed: one last keychain read.
            None => self.get(key).is_some(),
        }
    }
}

#[cfg(all(any(windows, target_os = "macos"), not(test)))]
mod keychain {
    use super::SERVICE;

    pub fn get(key: &str) -> Option<String> {
        keyring::Entry::new(SERVICE, key).ok()?.get_password().ok()
    }

    pub fn set(key: &str, value: Option<&str>) -> Result<(), String> {
        let entry = keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())?;
        match value {
            Some(v) => entry.set_password(v).map_err(|e| e.to_string()),
            None => match entry.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(e.to_string()),
            },
        }
    }
}

/// Tests and other platforms (development only): secrets live in memory for the session.
#[cfg(any(test, not(any(windows, target_os = "macos"))))]
mod keychain {
    use termly_core::SecretStore;

    static MEM: std::sync::LazyLock<termly_core::MemorySecrets> =
        std::sync::LazyLock::new(Default::default);

    pub fn get(key: &str) -> Option<String> {
        let _ = super::SERVICE;
        MEM.get(key)
    }

    pub fn set(key: &str, value: Option<&str>) -> Result<(), String> {
        MEM.set(key, value)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store(dir: &std::path::Path) -> KeychainSecrets {
        KeychainSecrets::open(dir.join("secrets-index.json"))
    }

    #[test]
    fn has_answers_from_the_index_after_a_set() {
        let dir = tempfile::tempdir().unwrap();
        let key = format!("test:{}:password", uuid::Uuid::new_v4());
        let secrets = store(dir.path());
        secrets.set(&key, Some("pw")).unwrap();

        let reopened = store(dir.path());
        assert_eq!(reopened.known(&key), Some(true));
        assert!(reopened.has(&key));

        reopened.set(&key, None).unwrap();
        assert_eq!(store(dir.path()).known(&key), Some(false));
        assert!(!store(dir.path()).has(&key));
    }

    #[test]
    fn has_reads_the_keychain_once_for_keys_saved_before_the_index() {
        let dir = tempfile::tempdir().unwrap();
        let key = format!("test:{}:password", uuid::Uuid::new_v4());
        keychain::set(&key, Some("pw")).unwrap();

        let secrets = store(dir.path());
        assert_eq!(secrets.known(&key), None);
        assert!(secrets.has(&key));
        assert_eq!(store(dir.path()).known(&key), Some(true));
    }
}
