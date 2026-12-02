use termly_core::SecretStore;

const SERVICE: &str = "Termly";

/// Passwords in the OS keychain (Windows Credential Manager / macOS Keychain).
pub struct KeychainSecrets;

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

/// Other platforms (development only): secrets live in memory for the session.
#[cfg(not(any(windows, target_os = "macos")))]
static MEM: std::sync::LazyLock<termly_core::MemorySecrets> =
    std::sync::LazyLock::new(Default::default);

#[cfg(not(any(windows, target_os = "macos")))]
impl SecretStore for KeychainSecrets {
    fn get(&self, key: &str) -> Option<String> {
        MEM.get(key)
    }

    fn set(&self, key: &str, value: Option<&str>) -> Result<(), String> {
        let _ = SERVICE;
        MEM.set(key, value)
    }
}
