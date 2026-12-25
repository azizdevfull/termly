use std::collections::HashMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::host::{Forward, Host, HostError};

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error(transparent)]
    Invalid(#[from] HostError),
    #[error("a host named {0:?} already exists")]
    DuplicateAlias(String),
    #[error("host not found")]
    NotFound,
    #[error("could not read or write hosts file: {0}")]
    Io(#[from] std::io::Error),
    #[error("hosts file is corrupt: {0}")]
    Corrupt(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, StoreError>;

#[derive(Serialize, Deserialize, Default)]
struct HostsFile {
    version: u32,
    hosts: Vec<Host>,
}

const FILE_VERSION: u32 = 1;

/// Outcome of adding many hosts at once.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ImportReport {
    pub added: usize,
    /// Aliases left out because a host with that alias already exists.
    pub skipped: Vec<String>,
}

/// Host list persisted as JSON. Holds no secrets.
pub struct HostStore {
    path: PathBuf,
    hosts: Mutex<Vec<Host>>,
}

impl HostStore {
    /// Opens the store; a missing file means an empty list.
    pub fn open(path: impl Into<PathBuf>) -> Result<Self> {
        let path = path.into();
        let hosts = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<HostsFile>(&bytes)?.hosts,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e.into()),
        };
        Ok(Self {
            path,
            hosts: Mutex::new(hosts),
        })
    }

    pub fn list(&self) -> Vec<Host> {
        self.lock().clone()
    }

    pub fn get(&self, id: &str) -> Option<Host> {
        self.lock().iter().find(|h| h.id == id).cloned()
    }

    /// Inserts a new host or replaces the one with the same id.
    pub fn save(&self, host: Host) -> Result<Host> {
        host.validate()?;
        let mut hosts = self.lock();
        if alias_taken(&hosts, &host.alias, Some(&host.id)) {
            return Err(StoreError::DuplicateAlias(host.alias));
        }
        let mut next = hosts.clone();
        match next.iter_mut().find(|h| h.id == host.id) {
            Some(slot) => *slot = host.clone(),
            None => next.push(host.clone()),
        }
        write_atomic(&self.path, &next)?;
        *hosts = next;
        Ok(host)
    }

    /// Puts the hosts with `ids` into `folder` (`None` = top level).
    /// Returns how many hosts changed; unknown ids are ignored.
    pub fn move_to(&self, ids: &[String], folder: Option<&str>) -> Result<usize> {
        let folder = crate::host::normalize_folder(folder);
        let mut hosts = self.lock();
        let mut next = hosts.clone();
        let mut changed = 0;
        for h in next.iter_mut().filter(|h| ids.contains(&h.id)) {
            if h.folder != folder {
                h.folder.clone_from(&folder);
                h.validate()?;
                changed += 1;
            }
        }
        if changed > 0 {
            write_atomic(&self.path, &next)?;
            *hosts = next;
        }
        Ok(changed)
    }

    /// Adds a port forward to a host, or replaces the one with the same id.
    pub fn save_forward(&self, host_id: &str, forward: Forward) -> Result<()> {
        self.edit(host_id, |h| {
            match h.forwards.iter_mut().find(|f| f.id == forward.id) {
                Some(slot) => *slot = forward,
                None => h.forwards.push(forward),
            }
        })
    }

    pub fn delete_forward(&self, host_id: &str, id: &str) -> Result<()> {
        self.edit(host_id, |h| h.forwards.retain(|f| f.id != id))
    }

    fn edit(&self, id: &str, change: impl FnOnce(&mut Host)) -> Result<()> {
        let mut hosts = self.lock();
        let mut next = hosts.clone();
        let host = next
            .iter_mut()
            .find(|h| h.id == id)
            .ok_or(StoreError::NotFound)?;
        change(host);
        host.validate()?;
        write_atomic(&self.path, &next)?;
        *hosts = next;
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<Host> {
        let mut hosts = self.lock();
        let pos = hosts
            .iter()
            .position(|h| h.id == id)
            .ok_or(StoreError::NotFound)?;
        let mut next = hosts.clone();
        let removed = next.remove(pos);
        write_atomic(&self.path, &next)?;
        *hosts = next;
        Ok(removed)
    }

    /// Adds hosts whose alias is not taken yet; invalid hosts are rejected up front.
    pub fn import(&self, incoming: Vec<Host>) -> Result<ImportReport> {
        for h in &incoming {
            h.validate()?;
        }
        let mut hosts = self.lock();
        let mut next = hosts.clone();
        let mut report = ImportReport::default();
        for h in incoming {
            if alias_taken(&next, &h.alias, None) {
                report.skipped.push(h.alias);
            } else {
                next.push(h);
                report.added += 1;
            }
        }
        if report.added > 0 {
            write_atomic(&self.path, &next)?;
            *hosts = next;
        }
        Ok(report)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<Host>> {
        // A panic while holding the lock cannot leave the Vec half-written:
        // every mutation builds `next` first and swaps it in at the end.
        self.hosts.lock().unwrap_or_else(|e| e.into_inner())
    }
}

fn alias_taken(hosts: &[Host], alias: &str, except_id: Option<&str>) -> bool {
    hosts
        .iter()
        .any(|h| h.alias.eq_ignore_ascii_case(alias) && Some(h.id.as_str()) != except_id)
}

/// Writes to a temp file and renames it, so a crash never leaves a half-written file.
fn write_atomic(path: &Path, hosts: &[Host]) -> Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let file = HostsFile {
        version: FILE_VERSION,
        hosts: hosts.to_vec(),
    };
    let tmp = path.with_extension("json.tmp");
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(&serde_json::to_vec_pretty(&file)?)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
}

/// Where passwords and key passphrases live. Desktop builds use the OS keychain.
pub trait SecretStore: Send + Sync {
    fn get(&self, key: &str) -> Option<String>;
    /// `None` deletes the secret.
    fn set(&self, key: &str, value: Option<&str>) -> std::result::Result<(), String>;
    /// Whether a secret is saved, without reading it where the store allows.
    fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }
}

/// Keychain key for a host secret, e.g. `host:<id>:password`.
pub fn secret_key(host_id: &str, kind: SecretKind) -> String {
    let kind = match kind {
        SecretKind::Password => "password",
        SecretKind::Passphrase => "passphrase",
        SecretKind::SudoPassword => "sudo-password",
    };
    format!("host:{host_id}:{kind}")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecretKind {
    Password,
    Passphrase,
    /// Password `sudo` asks for, when it differs from the login password.
    SudoPassword,
}

/// In-memory secrets for tests and platforms without a keychain.
#[derive(Default)]
pub struct MemorySecrets(Mutex<HashMap<String, String>>);

impl SecretStore for MemorySecrets {
    fn get(&self, key: &str) -> Option<String> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(key)
            .cloned()
    }

    fn set(&self, key: &str, value: Option<&str>) -> std::result::Result<(), String> {
        let mut map = self.0.lock().unwrap_or_else(|e| e.into_inner());
        match value {
            Some(v) => map.insert(key.to_owned(), v.to_owned()),
            None => map.remove(key),
        };
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::host::{AuthMethod, PermissionLevel};

    fn host(id: &str, alias: &str) -> Host {
        Host {
            id: id.into(),
            alias: alias.into(),
            address: "203.0.113.10".into(),
            port: 22,
            user: "deploy".into(),
            auth: AuthMethod::Agent,
            tags: vec![],
            permission: PermissionLevel::Ask,
            folder: None,
            jump: None,
            sudo: crate::SudoMode::default(),
            forwards: vec![],
        }
    }

    #[test]
    fn move_to_sets_and_clears_folders_and_persists() {
        let (dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        store.save(host("b", "db")).unwrap();
        let ids = vec!["a".to_owned(), "b".to_owned(), "nope".to_owned()];
        assert_eq!(store.move_to(&ids, Some("  Production ")).unwrap(), 2);
        assert_eq!(store.move_to(&ids, Some("Production")).unwrap(), 0);
        let reopened = HostStore::open(dir.path().join("hosts.json")).unwrap();
        assert_eq!(
            reopened.get("a").unwrap().folder.as_deref(),
            Some("Production")
        );
        assert_eq!(store.move_to(&["a".to_owned()], Some("  ")).unwrap(), 1);
        assert_eq!(store.get("a").unwrap().folder, None);
        assert!(store.move_to(&["b".to_owned()], Some("bad\nname")).is_err());
        assert_eq!(
            store.get("b").unwrap().folder.as_deref(),
            Some("Production")
        );
    }

    #[test]
    fn forwards_are_saved_replaced_and_deleted() {
        let (dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        let mut f = Forward {
            id: "f".into(),
            name: "MySQL".into(),
            local_port: 3307,
            target: Some(crate::Target {
                host: "127.0.0.1".into(),
                port: 3306,
            }),
        };
        store.save_forward("a", f.clone()).unwrap();
        f.local_port = 3308;
        store.save_forward("a", f.clone()).unwrap();
        let reopened = HostStore::open(dir.path().join("hosts.json")).unwrap();
        assert_eq!(reopened.get("a").unwrap().forwards, vec![f.clone()]);
        assert!(matches!(
            store.save_forward("nope", f.clone()),
            Err(StoreError::NotFound)
        ));
        f.local_port = 0;
        assert!(store.save_forward("a", f).is_err());
        store.delete_forward("a", "f").unwrap();
        assert!(store.get("a").unwrap().forwards.is_empty());
    }

    fn temp_store() -> (tempfile::TempDir, HostStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = HostStore::open(dir.path().join("hosts.json")).unwrap();
        (dir, store)
    }

    #[test]
    fn missing_file_is_empty() {
        let (_dir, store) = temp_store();
        assert!(store.list().is_empty());
    }

    #[test]
    fn save_persists_and_reloads() {
        let (dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        let reopened = HostStore::open(dir.path().join("hosts.json")).unwrap();
        assert_eq!(reopened.list(), vec![host("a", "web")]);
    }

    #[test]
    fn save_replaces_same_id() {
        let (_dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        store.save(host("a", "web-renamed")).unwrap();
        let list = store.list();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].alias, "web-renamed");
    }

    #[test]
    fn duplicate_alias_rejected_case_insensitively() {
        let (_dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        let err = store.save(host("b", "WEB")).unwrap_err();
        assert!(matches!(err, StoreError::DuplicateAlias(a) if a == "WEB"));
    }

    #[test]
    fn invalid_host_not_saved() {
        let (_dir, store) = temp_store();
        let mut h = host("a", "web");
        h.port = 0;
        assert!(matches!(store.save(h), Err(StoreError::Invalid(_))));
        assert!(store.list().is_empty());
    }

    #[test]
    fn delete_removes_and_reports_missing() {
        let (_dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        assert_eq!(store.delete("a").unwrap().alias, "web");
        assert!(store.list().is_empty());
        assert!(matches!(store.delete("a"), Err(StoreError::NotFound)));
    }

    #[test]
    fn import_skips_taken_aliases() {
        let (_dir, store) = temp_store();
        store.save(host("a", "web")).unwrap();
        let report = store
            .import(vec![host("b", "web"), host("c", "db"), host("d", "DB")])
            .unwrap();
        assert_eq!(report.added, 1);
        assert_eq!(report.skipped, vec!["web".to_string(), "DB".to_string()]);
        assert_eq!(store.list().len(), 2);
    }

    #[test]
    fn corrupt_file_is_an_error_not_an_empty_list() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("hosts.json");
        fs::write(&path, b"{not json").unwrap();
        assert!(matches!(
            HostStore::open(&path),
            Err(StoreError::Corrupt(_))
        ));
    }

    #[test]
    fn memory_secrets_set_get_delete() {
        let s = MemorySecrets::default();
        let key = secret_key("a", SecretKind::Password);
        assert_eq!(key, "host:a:password");
        s.set(&key, Some("pw")).unwrap();
        assert_eq!(s.get(&key).as_deref(), Some("pw"));
        s.set(&key, None).unwrap();
        assert_eq!(s.get(&key), None);
    }
}
