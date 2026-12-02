//! SSH connections: host key verification, authentication and a connection test.
//!
//! Host keys are checked against the user's `~/.ssh/known_hosts` first, then
//! Termly's own file. An unknown key is never trusted silently: the caller
//! gets its fingerprint and must pass it back as `accept_fingerprint`.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use russh::client::{self, AuthResult, Handle};
use russh::keys::{self, HashAlg, PrivateKeyWithHashAlg, PublicKey, PublicKeyOrCertificate};
use russh::{ChannelMsg, Disconnect};
use serde::Serialize;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(12);
const EXEC_TIMEOUT: Duration = Duration::from_secs(6);
/// Keys OpenSSH tries when no `IdentityFile` is given, in its order.
const DEFAULT_KEYS: [&str; 3] = ["id_ed25519", "id_ecdsa", "id_rsa"];

/// How to log in. Secret values are only held for the duration of a connect.
pub enum Credentials {
    Password(String),
    Key {
        path: PathBuf,
        passphrase: Option<String>,
    },
    /// ssh-agent first, then the default keys in `~/.ssh`, like `ssh` does.
    AgentOrDefaultKeys,
}

pub struct Target<'a> {
    pub address: &'a str,
    pub port: u16,
    pub user: &'a str,
}

/// Where host keys are looked up and learned.
pub struct KnownHosts {
    /// The user's OpenSSH file, read-only for Termly.
    pub user_file: Option<PathBuf>,
    /// Termly's own file; keys the user approves in Termly are written here.
    pub termly_file: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "kebab-case")]
pub enum TestOutcome {
    #[serde(rename_all = "camelCase")]
    Ok {
        latency_ms: u64,
        auth_method: String,
        /// `uname -srm` output, when the server allows exec.
        server: Option<String>,
    },
    /// First connection: the user must confirm this fingerprint.
    #[serde(rename_all = "camelCase")]
    UnknownHostKey {
        fingerprint: String,
        algorithm: String,
    },
    /// The server presents a different key than recorded. Possible MITM.
    #[serde(rename_all = "camelCase")]
    HostKeyChanged {
        fingerprint: String,
        algorithm: String,
    },
    AuthFailed {
        tried: Vec<String>,
    },
    Error {
        message: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum KeyVerdict {
    Trusted,
    Unknown {
        fingerprint: String,
        algorithm: String,
    },
    Changed {
        fingerprint: String,
        algorithm: String,
    },
}

struct Verifier {
    host: String,
    port: u16,
    known: Arc<KnownHosts>,
    accept_fingerprint: Option<String>,
    verdict: Arc<Mutex<Option<KeyVerdict>>>,
}

fn fingerprint(key: &PublicKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

/// `Ok(Some(true))` match, `Ok(Some(false))` changed, `Ok(None)` not recorded.
fn lookup(path: &Path, host: &str, port: u16, key: &PublicKey) -> Result<Option<bool>, String> {
    if !path.exists() {
        return Ok(None);
    }
    match keys::check_known_hosts_path(host, port, key, path) {
        Ok(true) => Ok(Some(true)),
        Ok(false) => Ok(None),
        Err(keys::Error::KeyChanged { .. }) => Ok(Some(false)),
        Err(e) => Err(format!("could not read {}: {e}", path.display())),
    }
}

impl Verifier {
    fn decide(&self, key: &PublicKey) -> Result<KeyVerdict, String> {
        let fp = fingerprint(key);
        let algorithm = key.algorithm().to_string();
        let files = self
            .known
            .user_file
            .iter()
            .chain(std::iter::once(&self.known.termly_file));
        for file in files {
            match lookup(file, &self.host, self.port, key)? {
                Some(true) => return Ok(KeyVerdict::Trusted),
                Some(false) => {
                    return Ok(KeyVerdict::Changed {
                        fingerprint: fp,
                        algorithm,
                    });
                }
                None => {}
            }
        }
        if self.accept_fingerprint.as_deref() == Some(fp.as_str()) {
            if let Some(dir) = self.known.termly_file.parent() {
                std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            }
            keys::known_hosts::learn_known_hosts_path(
                &self.host,
                self.port,
                key,
                &self.known.termly_file,
            )
            .map_err(|e| format!("could not save host key: {e}"))?;
            return Ok(KeyVerdict::Trusted);
        }
        Ok(KeyVerdict::Unknown {
            fingerprint: fp,
            algorithm,
        })
    }
}

impl client::Handler for Verifier {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let key = match server_key {
            PublicKeyOrCertificate::PublicKey { key, .. } => key.clone(),
            PublicKeyOrCertificate::Certificate(cert) => {
                PublicKey::new(cert.public_key().clone(), "")
            }
        };
        // An unreadable known_hosts file must not turn into "trusted".
        let verdict = self.decide(&key).unwrap_or_else(|_| KeyVerdict::Unknown {
            fingerprint: fingerprint(&key),
            algorithm: key.algorithm().to_string(),
        });
        let trusted = verdict == KeyVerdict::Trusted;
        *self.verdict.lock().unwrap_or_else(|e| e.into_inner()) = Some(verdict);
        Ok(trusted)
    }
}

/// Connects, authenticates, runs `uname -srm`, and disconnects.
pub async fn test_connection(
    target: Target<'_>,
    credentials: Credentials,
    known: Arc<KnownHosts>,
    home: Option<&Path>,
    accept_fingerprint: Option<String>,
) -> TestOutcome {
    let started = Instant::now();
    let verdict = Arc::new(Mutex::new(None));
    let verifier = Verifier {
        host: target.address.to_owned(),
        port: target.port,
        known,
        accept_fingerprint,
        verdict: verdict.clone(),
    };
    let config = Arc::new(client::Config {
        inactivity_timeout: Some(Duration::from_secs(30)),
        ..Default::default()
    });

    let connect = client::connect(config, (target.address, target.port), verifier);
    let mut handle = match tokio::time::timeout(CONNECT_TIMEOUT, connect).await {
        Err(_) => return error(format!("timed out after {}s", CONNECT_TIMEOUT.as_secs())),
        Ok(Ok(h)) => h,
        Ok(Err(e)) => {
            let seen = verdict.lock().unwrap_or_else(|e| e.into_inner()).clone();
            return match seen {
                Some(KeyVerdict::Unknown {
                    fingerprint,
                    algorithm,
                }) => TestOutcome::UnknownHostKey {
                    fingerprint,
                    algorithm,
                },
                Some(KeyVerdict::Changed {
                    fingerprint,
                    algorithm,
                }) => TestOutcome::HostKeyChanged {
                    fingerprint,
                    algorithm,
                },
                _ => error(e.to_string()),
            };
        }
    };

    let auth = tokio::time::timeout(
        CONNECT_TIMEOUT,
        authenticate(&mut handle, target.user, credentials, home),
    )
    .await;
    let auth_method = match auth {
        Err(_) => return error("authentication timed out".into()),
        Ok(Err(e)) => return error(e),
        Ok(Ok(Err(tried))) => return TestOutcome::AuthFailed { tried },
        Ok(Ok(Ok(method))) => method,
    };
    let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);

    let server = tokio::time::timeout(EXEC_TIMEOUT, exec(&handle, "uname -srm"))
        .await
        .ok()
        .flatten();
    let _ = handle.disconnect(Disconnect::ByApplication, "", "en").await;

    TestOutcome::Ok {
        latency_ms,
        auth_method,
        server,
    }
}

fn error(message: String) -> TestOutcome {
    TestOutcome::Error { message }
}

/// `Ok(Ok(method))` on success, `Ok(Err(tried))` when every method was refused.
async fn authenticate(
    handle: &mut Handle<Verifier>,
    user: &str,
    credentials: Credentials,
    home: Option<&Path>,
) -> Result<Result<String, Vec<String>>, String> {
    let mut tried = Vec::new();
    match credentials {
        Credentials::Password(pw) => {
            let r = handle
                .authenticate_password(user, pw)
                .await
                .map_err(|e| e.to_string())?;
            if r.success() {
                return Ok(Ok("password".into()));
            }
            tried.push("password".into());
        }
        Credentials::Key { path, passphrase } => {
            let key = keys::load_secret_key(&path, passphrase.as_deref())
                .map_err(|e| format!("could not load key {}: {}", path.display(), key_error(&e)))?;
            if try_key(handle, user, key).await? {
                return Ok(Ok(format!("key {}", path.display())));
            }
            tried.push(format!("key {}", path.display()));
        }
        Credentials::AgentOrDefaultKeys => {
            match try_agent(handle, user).await {
                Ok(Some(comment)) => return Ok(Ok(format!("ssh-agent ({comment})"))),
                Ok(None) => tried.push("ssh-agent".into()),
                Err(why) => tried.push(format!("ssh-agent: {why}")),
            }
            let dir = home.map(|h| h.join(".ssh"));
            for name in DEFAULT_KEYS {
                let Some(path) = dir.as_ref().map(|d| d.join(name)) else {
                    break;
                };
                if !path.exists() {
                    continue;
                }
                match keys::load_secret_key(&path, None) {
                    Ok(key) => {
                        if try_key(handle, user, key).await? {
                            return Ok(Ok(format!("key {}", path.display())));
                        }
                        tried.push(format!("key {}", path.display()));
                    }
                    Err(e) => tried.push(format!("key {}: {}", path.display(), key_error(&e))),
                }
            }
        }
    }
    Ok(Err(tried))
}

fn key_error(e: &keys::Error) -> String {
    match e {
        keys::Error::KeyIsEncrypted => "it is encrypted; set its passphrase".into(),
        other => other.to_string(),
    }
}

async fn try_key(
    handle: &mut Handle<Verifier>,
    user: &str,
    key: keys::PrivateKey,
) -> Result<bool, String> {
    let hash = handle
        .best_supported_rsa_hash()
        .await
        .ok()
        .flatten()
        .flatten();
    let r: AuthResult = handle
        .authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash))
        .await
        .map_err(|e| e.to_string())?;
    Ok(r.success())
}

/// `Ok(Some(comment))` when an agent key was accepted, `Ok(None)` when none was.
async fn try_agent(handle: &mut Handle<Verifier>, user: &str) -> Result<Option<String>, String> {
    let mut agent = connect_agent().await?;
    let identities = agent
        .request_identities()
        .await
        .map_err(|e| e.to_string())?;
    if identities.is_empty() {
        return Err("no keys loaded".into());
    }
    let hash = handle
        .best_supported_rsa_hash()
        .await
        .ok()
        .flatten()
        .flatten();
    for id in identities {
        let key = id.public_key().into_owned();
        let comment = key.comment().to_string();
        let r = handle
            .authenticate_publickey_with(user, key, hash, &mut agent)
            .await
            .map_err(|e| e.to_string())?;
        if r.success() {
            return Ok(Some(if comment.is_empty() {
                "key".into()
            } else {
                comment
            }));
        }
    }
    Ok(None)
}

type DynAgent = keys::agent::client::AgentClient<
    Box<dyn keys::agent::client::AgentStream + Send + Unpin + 'static>,
>;

#[cfg(unix)]
async fn connect_agent() -> Result<DynAgent, String> {
    keys::agent::client::AgentClient::connect_env()
        .await
        .map(|a| a.dynamic())
        .map_err(|_| "not running".into())
}

#[cfg(windows)]
async fn connect_agent() -> Result<DynAgent, String> {
    use keys::agent::client::AgentClient;
    if let Ok(a) = AgentClient::connect_named_pipe(r"\\.\pipe\openssh-ssh-agent").await {
        return Ok(a.dynamic());
    }
    AgentClient::connect_pageant()
        .await
        .map(|a| a.dynamic())
        .map_err(|_| "neither OpenSSH agent nor Pageant is running".into())
}

/// Runs one command; returns trimmed stdout when it exits cleanly.
async fn exec(handle: &Handle<Verifier>, command: &str) -> Option<String> {
    let mut channel = handle.channel_open_session().await.ok()?;
    channel.exec(true, command).await.ok()?;
    let mut out = Vec::new();
    let mut status = None;
    while let Some(msg) = channel.wait().await {
        match msg {
            ChannelMsg::Data { data } if out.len() < 4096 => out.extend_from_slice(&data),
            ChannelMsg::ExitStatus { exit_status } => status = Some(exit_status),
            ChannelMsg::Close => break,
            _ => {}
        }
    }
    let text = String::from_utf8_lossy(&out).trim().to_owned();
    (status == Some(0) && !text.is_empty()).then_some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY_A: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIF08pmAVyvUFKP418iSsXfwAPPsp3OxLVM4JFK9Hm2xU";
    const KEY_B: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIPpppDS1vQ1KSFbZVMaZcjT/njnOvTJ+8BgS4WRfLxY2";

    fn key(b64: &str) -> PublicKey {
        keys::parse_public_key_base64(b64).unwrap()
    }

    fn verifier(dir: &Path, user_file: Option<&str>, accept: Option<String>) -> Verifier {
        let user_path = dir.join("user_known_hosts");
        if let Some(contents) = user_file {
            std::fs::write(&user_path, contents).unwrap();
        }
        Verifier {
            host: "example.com".into(),
            port: 22,
            known: Arc::new(KnownHosts {
                user_file: Some(user_path),
                termly_file: dir.join("termly").join("known_hosts"),
            }),
            accept_fingerprint: accept,
            verdict: Arc::default(),
        }
    }

    #[test]
    fn unknown_key_is_not_trusted() {
        let dir = tempfile::tempdir().unwrap();
        let v = verifier(dir.path(), None, None);
        assert!(matches!(
            v.decide(&key(KEY_A)),
            Ok(KeyVerdict::Unknown { .. })
        ));
    }

    #[test]
    fn key_in_user_known_hosts_is_trusted() {
        let dir = tempfile::tempdir().unwrap();
        let line = format!("example.com ssh-ed25519 {KEY_A}\n");
        let v = verifier(dir.path(), Some(&line), None);
        assert_eq!(v.decide(&key(KEY_A)), Ok(KeyVerdict::Trusted));
    }

    #[test]
    fn changed_key_is_reported_even_if_accepted() {
        let dir = tempfile::tempdir().unwrap();
        let line = format!("example.com ssh-ed25519 {KEY_A}\n");
        let accept = Some(fingerprint(&key(KEY_B)));
        let v = verifier(dir.path(), Some(&line), accept);
        assert!(matches!(
            v.decide(&key(KEY_B)),
            Ok(KeyVerdict::Changed { .. })
        ));
    }

    #[test]
    fn accepted_fingerprint_is_learned_into_termly_file_only() {
        let dir = tempfile::tempdir().unwrap();
        let fp = fingerprint(&key(KEY_A));
        let v = verifier(dir.path(), None, Some(fp));
        assert_eq!(v.decide(&key(KEY_A)), Ok(KeyVerdict::Trusted));
        assert!(!dir.path().join("user_known_hosts").exists());

        // Next time it is trusted without any acceptance.
        let again = verifier(dir.path(), None, None);
        assert_eq!(again.decide(&key(KEY_A)), Ok(KeyVerdict::Trusted));
    }

    #[test]
    fn wrong_accepted_fingerprint_does_not_trust() {
        let dir = tempfile::tempdir().unwrap();
        let v = verifier(dir.path(), None, Some("SHA256:something-else".into()));
        assert!(matches!(
            v.decide(&key(KEY_A)),
            Ok(KeyVerdict::Unknown { .. })
        ));
    }

    #[test]
    fn outcome_serializes_for_the_ui() {
        let o = TestOutcome::UnknownHostKey {
            fingerprint: "SHA256:x".into(),
            algorithm: "ssh-ed25519".into(),
        };
        assert_eq!(
            serde_json::to_string(&o).unwrap(),
            r#"{"status":"unknown-host-key","fingerprint":"SHA256:x","algorithm":"ssh-ed25519"}"#
        );
    }
}

/// Live check against a real server: `cargo test -p termly-core -- --ignored live_`.
#[cfg(test)]
mod live {
    use super::*;

    #[tokio::test(flavor = "current_thread")]
    #[ignore = "needs network"]
    async fn live_github_host_key_flow() {
        let dir = tempfile::tempdir().unwrap();
        let known = Arc::new(KnownHosts {
            user_file: None,
            termly_file: dir.path().join("known_hosts"),
        });
        let target = || Target {
            address: "github.com",
            port: 22,
            user: "git",
        };
        let first = test_connection(
            target(),
            Credentials::Password("x".into()),
            known.clone(),
            None,
            None,
        )
        .await;
        let TestOutcome::UnknownHostKey { fingerprint, .. } = first else {
            panic!("expected unknown host key, got {first:?}");
        };
        let second = test_connection(
            target(),
            Credentials::Password("x".into()),
            known.clone(),
            None,
            Some(fingerprint),
        )
        .await;
        assert!(
            matches!(second, TestOutcome::AuthFailed { .. }),
            "{second:?}"
        );
        let third = test_connection(
            target(),
            Credentials::Password("x".into()),
            known,
            None,
            None,
        )
        .await;
        assert!(matches!(third, TestOutcome::AuthFailed { .. }), "{third:?}");
    }
}
