use std::path::Path;

use termly_core::SecretStore;

/// Where host passwords and key passphrases live on this platform.
pub fn store(data_dir: &Path) -> Box<dyn SecretStore> {
    #[cfg(any(windows, target_os = "macos"))]
    {
        let _ = data_dir;
        Box::new(KeychainSecrets)
    }
    #[cfg(target_os = "android")]
    {
        Box::new(FileSecrets::new(data_dir.join("secrets.json")))
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "android")))]
    {
        let _ = data_dir;
        Box::new(termly_core::MemorySecrets::default())
    }
}

/// Passwords in the OS keychain (Windows Credential Manager / macOS Keychain).
#[cfg(any(windows, target_os = "macos"))]
struct KeychainSecrets;

#[cfg(any(windows, target_os = "macos"))]
const SERVICE: &str = "Termly";

#[cfg(any(windows, target_os = "macos"))]
impl SecretStore for KeychainSecrets {
    fn get(&self, key: &str) -> Option<String> {
        keyring::Entry::new(SERVICE, key).ok()?.get_password().ok()
    }

    fn set(&self, key: &str, value: Option<&str>) -> Result<(), String> {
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

/// Android: a JSON file in the app's private storage, which other apps cannot
/// read. Not encrypted with the Android Keystore yet.
#[cfg(target_os = "android")]
struct FileSecrets {
    path: std::path::PathBuf,
    lock: std::sync::Mutex<()>,
}

#[cfg(target_os = "android")]
type SecretMap = std::collections::BTreeMap<String, String>;

#[cfg(target_os = "android")]
impl FileSecrets {
    fn new(path: std::path::PathBuf) -> Self {
        Self {
            path,
            lock: std::sync::Mutex::new(()),
        }
    }

    fn read(&self) -> SecretMap {
        std::fs::read(&self.path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }
}

#[cfg(target_os = "android")]
impl SecretStore for FileSecrets {
    fn get(&self, key: &str) -> Option<String> {
        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        self.read().remove(key)
    }

    fn set(&self, key: &str, value: Option<&str>) -> Result<(), String> {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;

        let _guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut map = self.read();
        match value {
            Some(v) => map.insert(key.to_owned(), v.to_owned()),
            None => map.remove(key),
        };
        let json = serde_json::to_vec(&map).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("tmp");
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        file.write_all(&json)
            .and_then(|()| file.sync_all())
            .and_then(|()| std::fs::rename(&tmp, &self.path))
            .map_err(|e| format!("could not save the secret: {e}"))
    }
}
