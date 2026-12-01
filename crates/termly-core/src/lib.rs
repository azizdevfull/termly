//! Termly core: host model, permission policy, vault and SSH.
//!
//! Secrets never live in these types. A [`Host`] only says *how* to
//! authenticate; the secret itself stays in the encrypted vault.

mod host;

pub use host::{AuthMethod, Host, HostError, PermissionLevel};
