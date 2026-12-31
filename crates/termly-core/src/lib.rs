//! Termly core: host model, persistence, secrets, and SSH config import.
//!
//! Secrets never live in these types. A [`Host`] only says *how* to
//! authenticate; passwords and passphrases go through a [`SecretStore`].

pub mod health;
mod host;
pub mod sftp;
pub mod ssh;
pub mod ssh_config;
mod store;
pub mod sudo;
pub mod tunnel;

pub use host::{
    AuthMethod, Forward, Host, HostError, MAX_FOLDER_LEN, PermissionLevel, SudoMode, Target,
    normalize_folder,
};
pub use store::{
    HostStore, ImportReport, MemorySecrets, SecretKind, SecretStore, StoreError, secret_key,
};

/// New random host id.
pub fn new_host_id() -> String {
    uuid::Uuid::new_v4().to_string()
}
