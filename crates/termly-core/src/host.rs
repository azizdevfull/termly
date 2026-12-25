use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// How much an AI agent may do on a host without asking the user.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PermissionLevel {
    /// Agent may only run read-only tools.
    ReadOnly,
    /// Every state-changing action needs user approval.
    #[default]
    Ask,
    /// Safe actions run automatically; dangerous ones still need approval.
    Auto,
}

/// How root commands (`sudo`) get their password when an AI agent asks to
/// run something as root. The password never reaches the agent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SudoMode {
    /// Only passwordless sudo (`NOPASSWD` in sudoers) works.
    #[default]
    NoPassword,
    /// The login password, for hosts that log in with one.
    LoginPassword,
    /// A separate sudo password kept in the secret store.
    Password,
}

/// How Termly authenticates to a host. Holds no secret material.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum AuthMethod {
    /// Password kept in the secret store under the host id.
    Password,
    /// Private key file; its passphrase, if any, is in the secret store.
    PrivateKey { path: PathBuf },
    /// System SSH agent (ssh-agent / Pageant).
    Agent,
}

/// Where a forwarded port leads, as seen from the server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Target {
    pub host: String,
    pub port: u16,
}

impl Target {
    pub fn is_valid(&self) -> bool {
        self.port != 0
            && (1..=253).contains(&self.host.len())
            && self
                .host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':'))
    }
}

impl std::fmt::Display for Target {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.host.contains(':') {
            write!(f, "[{}]:{}", self.host, self.port)
        } else {
            write!(f, "{}:{}", self.host, self.port)
        }
    }
}

/// A saved port forward: a port on this computer that leads through the host.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Forward {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub local_port: u16,
    /// `None` is a SOCKS5 proxy: each client names its own target.
    #[serde(default)]
    pub target: Option<Target>,
}

/// A server the user manages. Agents see only the alias, tags and status.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Host {
    /// Stable id; secrets are keyed by it so renaming the alias keeps them.
    pub id: String,
    pub alias: String,
    pub address: String,
    pub port: u16,
    pub user: String,
    pub auth: AuthMethod,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub permission: PermissionLevel,
    /// Folder in the host list; `None` is the top level.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
    /// Id of a saved host to connect through first (`ProxyJump`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jump: Option<String>,
    /// Where `sudo` gets its password for agents' root commands.
    #[serde(default)]
    pub sudo: SudoMode,
    /// Saved port forwards.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub forwards: Vec<Forward>,
}

/// Longest folder name, in characters.
pub const MAX_FOLDER_LEN: usize = 64;

fn folder_ok(f: &str) -> bool {
    let len = f.chars().count();
    (1..=MAX_FOLDER_LEN).contains(&len) && f.trim() == f && !f.chars().any(char::is_control)
}

/// Trims a folder name; blank means the top level.
pub fn normalize_folder(folder: Option<&str>) -> Option<String> {
    folder
        .map(str::trim)
        .filter(|f| !f.is_empty())
        .map(str::to_owned)
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum HostError {
    #[error("alias must not be empty")]
    EmptyAlias,
    #[error("alias {0:?} may only contain letters, digits, '-', '_' and '.'")]
    InvalidAlias(String),
    #[error("address must not be empty")]
    EmptyAddress,
    #[error("port must not be 0")]
    ZeroPort,
    #[error("user must not be empty")]
    EmptyUser,
    #[error("folder name must be 1 to {MAX_FOLDER_LEN} characters without line breaks")]
    InvalidFolder,
    #[error("a host cannot be its own jump host")]
    SelfJump,
    #[error("sudo can use the login password only on hosts that log in with a password")]
    SudoWithoutLoginPassword,
    #[error("the local port must be from 1 to 65535")]
    ForwardPort,
    #[error("{0:?} is not a valid target for a forwarded port")]
    ForwardTarget(String),
    #[error("the name can be at most {MAX_FOLDER_LEN} characters without line breaks")]
    ForwardName,
}

impl Host {
    pub const DEFAULT_PORT: u16 = 22;

    /// Checks fields that would make the host unusable or unsafe to expose.
    pub fn validate(&self) -> Result<(), HostError> {
        if self.alias.is_empty() {
            return Err(HostError::EmptyAlias);
        }
        let alias_ok = self
            .alias
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
        if !alias_ok {
            return Err(HostError::InvalidAlias(self.alias.clone()));
        }
        if self.address.trim().is_empty() {
            return Err(HostError::EmptyAddress);
        }
        if self.port == 0 {
            return Err(HostError::ZeroPort);
        }
        if self.user.trim().is_empty() {
            return Err(HostError::EmptyUser);
        }
        if let Some(f) = &self.folder
            && !folder_ok(f)
        {
            return Err(HostError::InvalidFolder);
        }
        if self.jump.as_deref() == Some(self.id.as_str()) {
            return Err(HostError::SelfJump);
        }
        if self.sudo == SudoMode::LoginPassword && self.auth != AuthMethod::Password {
            return Err(HostError::SudoWithoutLoginPassword);
        }
        for f in &self.forwards {
            if f.local_port == 0 {
                return Err(HostError::ForwardPort);
            }
            if let Some(t) = f.target.as_ref().filter(|t| !t.is_valid()) {
                return Err(HostError::ForwardTarget(t.to_string()));
            }
            if !f.name.is_empty() && !folder_ok(&f.name) {
                return Err(HostError::ForwardName);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn host() -> Host {
        Host {
            id: "h1".into(),
            alias: "prod-api".into(),
            address: "203.0.113.10".into(),
            port: Host::DEFAULT_PORT,
            user: "deploy".into(),
            auth: AuthMethod::Agent,
            tags: vec!["prod".into()],
            permission: PermissionLevel::default(),
            folder: None,
            jump: None,
            sudo: SudoMode::default(),
            forwards: vec![],
        }
    }

    fn forward(local_port: u16, target: &str) -> Forward {
        Forward {
            id: "f1".into(),
            name: String::new(),
            local_port,
            target: Some(Target {
                host: target.into(),
                port: 3306,
            }),
        }
    }

    #[test]
    fn valid_host_passes() {
        assert_eq!(host().validate(), Ok(()));
    }

    #[test]
    fn default_permission_is_ask() {
        assert_eq!(PermissionLevel::default(), PermissionLevel::Ask);
    }

    #[test]
    fn rejects_bad_fields() {
        let cases = [
            (
                Host {
                    alias: String::new(),
                    ..host()
                },
                HostError::EmptyAlias,
            ),
            (
                Host {
                    alias: "prod api".into(),
                    ..host()
                },
                HostError::InvalidAlias("prod api".into()),
            ),
            (
                Host {
                    address: " ".into(),
                    ..host()
                },
                HostError::EmptyAddress,
            ),
            (Host { port: 0, ..host() }, HostError::ZeroPort),
            (
                Host {
                    jump: Some("h1".into()),
                    ..host()
                },
                HostError::SelfJump,
            ),
            (
                Host {
                    folder: Some("a\nb".into()),
                    ..host()
                },
                HostError::InvalidFolder,
            ),
            (
                Host {
                    folder: Some("x".repeat(MAX_FOLDER_LEN + 1)),
                    ..host()
                },
                HostError::InvalidFolder,
            ),
            (
                Host {
                    user: String::new(),
                    ..host()
                },
                HostError::EmptyUser,
            ),
            (
                Host {
                    sudo: SudoMode::LoginPassword,
                    ..host()
                },
                HostError::SudoWithoutLoginPassword,
            ),
            (
                Host {
                    forwards: vec![forward(0, "db")],
                    ..host()
                },
                HostError::ForwardPort,
            ),
            (
                Host {
                    forwards: vec![forward(3307, "a b")],
                    ..host()
                },
                HostError::ForwardTarget("a b:3306".into()),
            ),
        ];
        for (h, expected) in cases {
            assert_eq!(h.validate(), Err(expected));
        }
    }

    #[test]
    fn missing_permission_deserializes_to_ask() {
        let json =
            r#"{"id":"h1","alias":"a","address":"h","port":22,"user":"u","auth":{"kind":"agent"}}"#;
        let h: Host = serde_json::from_str(json).unwrap();
        assert_eq!(h.permission, PermissionLevel::Ask);
        assert_eq!(h.sudo, SudoMode::NoPassword);
        assert!(h.tags.is_empty());
    }
}
