//! SSH connections: host key verification, authentication, connection tests
//! and interactive shell sessions.
//!
//! Host keys are checked against the user's `~/.ssh/known_hosts` first, then
//! Termly's own file. An unknown key is never trusted silently: the caller
//! gets its fingerprint and must pass it back as `accept_fingerprint`. A key
//! that conflicts with a recorded one is only taken with `replace_key` as well,
//! after the user saw the warning; the user's own file is never edited.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use russh::client::{self, AuthResult, Handle};
use russh::keys::{self, HashAlg, PrivateKeyWithHashAlg, PublicKey, PublicKeyOrCertificate};
use russh::{ChannelMsg, ChannelOpenFailure, ChannelStream, ChannelWriteHalf, Disconnect};
use serde::Serialize;

use crate::host::Target;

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
    /// ssh-agent first, then default keys, like `ssh` does.
    AgentOrDefaultKeys,
}

/// Extra key folders to try only if everything else failed (e.g. WSL homes).
/// Lazy, because finding them can be slow.
pub type FallbackKeyDirs = Box<dyn FnOnce() -> Vec<PathBuf> + Send>;

/// Everything needed to open one authenticated connection.
pub struct ConnectRequest {
    pub address: String,
    pub port: u16,
    pub user: String,
    pub credentials: Credentials,
    pub known: Arc<KnownHosts>,
    /// Folders holding default keys (`~/.ssh`), tried after the agent.
    pub key_dirs: Vec<PathBuf>,
    pub fallback_key_dirs: Option<FallbackKeyDirs>,
    /// Fingerprint the user approved after an `unknown-host-key` outcome.
    pub accept_fingerprint: Option<String>,
    /// The approved key replaces a different one on record (server
    /// reinstalled). Without it a changed key is never accepted.
    pub replace_key: bool,
    /// Connect through this host first (`ProxyJump`); it may have its own jump.
    pub jump: Option<Box<ConnectRequest>>,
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
        /// Set when the key belongs to a jump host, not the target.
        #[serde(skip_serializing_if = "Option::is_none")]
        via: Option<String>,
    },
    /// The server presents a different key than recorded. Possible MITM.
    #[serde(rename_all = "camelCase")]
    HostKeyChanged {
        fingerprint: String,
        algorithm: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        via: Option<String>,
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
    /// Trust could not be decided, e.g. a known_hosts file was unreadable.
    Failed(String),
}

pub struct Verifier {
    host: String,
    port: u16,
    known: Arc<KnownHosts>,
    accept_fingerprint: Option<String>,
    replace_key: bool,
    verdict: Arc<Mutex<Option<KeyVerdict>>>,
}

pub(crate) fn fingerprint(key: &PublicKey) -> String {
    key.fingerprint(HashAlg::Sha256).to_string()
}

/// Whether `name` matches one known_hosts host pattern: plain, wildcard
/// (`*`, `?`) or hashed (`|1|salt|hash`).
fn pattern_matches(name: &str, pattern: &str) -> bool {
    if let Some(rest) = pattern.strip_prefix("|1|") {
        use hmac::{Hmac, KeyInit, Mac};
        let mut parts = rest.split('|');
        let (Some(salt), Some(hash)) = (parts.next(), parts.next()) else {
            return false;
        };
        let decode = |s: &str| data_encoding::BASE64.decode(s.as_bytes()).ok();
        let (Some(salt), Some(hash)) = (decode(salt), decode(hash)) else {
            return false;
        };
        let Ok(mac) = <Hmac<sha1::Sha1> as KeyInit>::new_from_slice(&salt) else {
            return false;
        };
        return mac
            .chain_update(name.as_bytes())
            .verify_slice(&hash)
            .is_ok();
    }
    glob(name.as_bytes(), pattern.to_ascii_lowercase().as_bytes())
}

fn glob(name: &[u8], pattern: &[u8]) -> bool {
    match pattern.split_first() {
        None => name.is_empty(),
        Some((b'*', rest)) => (0..=name.len()).any(|i| glob(&name[i..], rest)),
        Some((b'?', rest)) => !name.is_empty() && glob(&name[1..], rest),
        Some((c, rest)) => name.first() == Some(c) && glob(&name[1..], rest),
    }
}

/// Whether a comma-separated host field matches; `!pattern` excludes.
fn hosts_match(name: &str, field: &str) -> bool {
    let mut matched = false;
    for pattern in field.split(',') {
        if let Some(negated) = pattern.strip_prefix('!') {
            if pattern_matches(name, negated) {
                return false;
            }
        } else if pattern_matches(name, pattern) {
            matched = true;
        }
    }
    matched
}

/// What a known_hosts file says about a server key.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Record {
    /// The key is on record.
    Match,
    /// Another key of the same type is on record.
    Conflict,
    /// The key is marked `@revoked`.
    Revoked,
}

/// The name known_hosts lines use for `host:port`.
fn entry_name(host: &str, port: u16) -> String {
    let host = host.to_ascii_lowercase();
    if port == 22 {
        host
    } else {
        format!("[{host}]:{port}")
    }
}

/// One parsed known_hosts line about `name`: its marker and key.
fn entry<'a>(line: &'a str, name: &str) -> Option<(Option<&'a str>, PublicKey)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let mut fields = line.split_whitespace();
    let mut first = fields.next();
    let marker = first.filter(|f| f.starts_with('@'));
    if marker.is_some() {
        first = fields.next();
    }
    let (Some(hosts), Some(_), Some(blob)) = (first, fields.next(), fields.next()) else {
        return None;
    };
    if !hosts_match(name, hosts) {
        return None;
    }
    let key = keys::parse_public_key_base64(blob).ok()?;
    Some((marker, key))
}

/// Looks the server up in a known_hosts file; `None` when it is not listed.
/// Lines that cannot be parsed are skipped, as OpenSSH does.
fn lookup(path: &Path, host: &str, port: u16, key: &PublicKey) -> Result<Option<Record>, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("could not read {}: {e}", path.display())),
    };
    let name = entry_name(host, port);
    let mut found = None;
    for (marker, recorded) in text.lines().filter_map(|l| entry(l, &name)) {
        match marker {
            None => {}
            Some("@revoked") if recorded == *key => return Ok(Some(Record::Revoked)),
            Some(_) => continue,
        }
        if recorded == *key {
            found = Some(Record::Match);
        } else if recorded.algorithm() == key.algorithm() && found.is_none() {
            found = Some(Record::Conflict);
        }
    }
    Ok(found)
}

/// Drops the lines of Termly's own file that conflict with `key`, so the
/// newly approved key is the only one of its type left there.
fn forget_conflicts(path: &Path, host: &str, port: u16, key: &PublicKey) -> Result<(), String> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("could not read {}: {e}", path.display())),
    };
    let name = entry_name(host, port);
    let kept: String = text
        .split_inclusive('\n')
        .filter(|line| {
            !matches!(entry(line, &name), Some((None, recorded))
                if recorded.algorithm() == key.algorithm() && recorded != *key)
        })
        .collect();
    if kept.len() == text.len() {
        return Ok(());
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, kept)
        .and_then(|()| std::fs::rename(&tmp, path))
        .map_err(|e| format!("could not update {}: {e}", path.display()))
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
        let mut records = Vec::new();
        for file in files {
            records.extend(lookup(file, &self.host, self.port, key)?);
        }
        let changed = || KeyVerdict::Changed {
            fingerprint: fp.clone(),
            algorithm: algorithm.clone(),
        };
        // Like OpenSSH: revoked always loses, any matching line trusts.
        if records.contains(&Record::Revoked) {
            return Ok(changed());
        }
        if records.contains(&Record::Match) {
            return Ok(KeyVerdict::Trusted);
        }
        let conflict = records.contains(&Record::Conflict);
        let approved = self.accept_fingerprint.as_deref() == Some(fp.as_str());
        if approved && (!conflict || self.replace_key) {
            let file = &self.known.termly_file;
            if let Some(dir) = file.parent() {
                std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            }
            if conflict {
                forget_conflicts(file, &self.host, self.port, key)?;
            }
            keys::known_hosts::learn_known_hosts_path(&self.host, self.port, key, file)
                .map_err(|e| format!("could not save host key: {e}"))?;
            return Ok(KeyVerdict::Trusted);
        }
        Ok(if conflict {
            changed()
        } else {
            KeyVerdict::Unknown {
                fingerprint: fp,
                algorithm,
            }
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
        // An unreadable file never turns into "trusted"; the user sees why.
        let verdict = self.decide(&key).unwrap_or_else(KeyVerdict::Failed);
        let trusted = verdict == KeyVerdict::Trusted;
        *self.verdict.lock().unwrap_or_else(|e| e.into_inner()) = Some(verdict);
        Ok(trusted)
    }
}

fn error(message: String) -> TestOutcome {
    TestOutcome::Error { message }
}

/// A connected, authenticated session. Dropping it disconnects.
pub struct Connection {
    pub(crate) handle: Handle<Verifier>,
    pub auth_method: String,
    /// The jump host connection carrying this one; kept alive with it.
    _jump: Option<Box<Connection>>,
}

/// Result of a non-interactive command.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExecOutput {
    pub stdout: String,
    pub stderr: String,
    pub exit_status: Option<u32>,
    /// Output went past the limit and was cut.
    pub truncated: bool,
}

/// Why the server did not connect a forwarded port.
pub enum TcpOpenError {
    /// The server answered, but would not or could not connect.
    Refused(ChannelOpenFailure),
    /// The SSH connection itself failed.
    Lost(String),
}

impl TcpOpenError {
    pub fn message(&self, target: &Target) -> String {
        match self {
            Self::Refused(ChannelOpenFailure::AdministrativelyProhibited) => {
                "the server does not allow port forwarding (AllowTcpForwarding in sshd_config)"
                    .into()
            }
            Self::Refused(_) => format!("the server could not connect to {target}"),
            Self::Lost(why) => format!("the connection was lost: {why}"),
        }
    }
}

impl Connection {
    /// Asks the server to connect to `target` for the local client `from`.
    pub async fn open_tcp(
        &self,
        target: &Target,
        from: std::net::SocketAddr,
    ) -> Result<ChannelStream<client::Msg>, TcpOpenError> {
        self.handle
            .channel_open_direct_tcpip(
                target.host.as_str(),
                u32::from(target.port),
                from.ip().to_string(),
                u32::from(from.port()),
            )
            .await
            .map(russh::Channel::into_stream)
            .map_err(|e| match e {
                russh::Error::ChannelOpenFailure(why) => TcpOpenError::Refused(why),
                other => TcpOpenError::Lost(other.to_string()),
            })
    }

    /// The server or network dropped the connection.
    pub fn is_closed(&self) -> bool {
        self.handle.is_closed() || self._jump.as_ref().is_some_and(|j| j.is_closed())
    }

    /// Runs `command` without a PTY, feeding `stdin` if given. Each stream
    /// keeps at most `max_output` bytes. The caller applies any timeout.
    pub async fn run(
        &self,
        command: &str,
        stdin: Option<&[u8]>,
        max_output: usize,
    ) -> Result<ExecOutput, String> {
        let mut channel = self
            .handle
            .channel_open_session()
            .await
            .map_err(|e| format!("could not open a channel: {e}"))?;
        channel
            .exec(true, command)
            .await
            .map_err(|e| format!("could not start the command: {e}"))?;
        if let Some(input) = stdin {
            channel
                .data(input)
                .await
                .map_err(|e| format!("could not send input: {e}"))?;
        }
        channel
            .eof()
            .await
            .map_err(|e| format!("could not send input: {e}"))?;

        let (mut out, mut err) = (Vec::new(), Vec::new());
        let mut result = ExecOutput::default();
        let keep = |buf: &mut Vec<u8>, data: &[u8], truncated: &mut bool| {
            let room = max_output.saturating_sub(buf.len());
            if data.len() > room {
                *truncated = true;
            }
            buf.extend_from_slice(&data[..data.len().min(room)]);
        };
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { data } => keep(&mut out, &data, &mut result.truncated),
                ChannelMsg::ExtendedData { data, .. } => {
                    keep(&mut err, &data, &mut result.truncated);
                }
                ChannelMsg::ExitStatus { exit_status } => result.exit_status = Some(exit_status),
                ChannelMsg::Close => break,
                _ => {}
            }
        }
        result.stdout = String::from_utf8_lossy(&out).into_owned();
        result.stderr = String::from_utf8_lossy(&err).into_owned();
        Ok(result)
    }
}

/// Connects and authenticates. `Err` is never `TestOutcome::Ok`.
/// `interactive` keeps idle connections alive instead of timing them out.
/// Marks an outcome as coming from the jump host `via`.
fn through_jump(outcome: TestOutcome, via: &str) -> TestOutcome {
    match outcome {
        TestOutcome::UnknownHostKey {
            fingerprint,
            algorithm,
            via: inner,
        } => TestOutcome::UnknownHostKey {
            fingerprint,
            algorithm,
            via: Some(inner.unwrap_or_else(|| via.to_owned())),
        },
        TestOutcome::HostKeyChanged {
            fingerprint,
            algorithm,
            via: inner,
        } => TestOutcome::HostKeyChanged {
            fingerprint,
            algorithm,
            via: Some(inner.unwrap_or_else(|| via.to_owned())),
        },
        TestOutcome::AuthFailed { tried } => error(format!(
            "jump host {via}: authentication failed (tried {})",
            tried.join(", ")
        )),
        TestOutcome::Error { message } => error(format!("jump host {via}: {message}")),
        ok @ TestOutcome::Ok { .. } => ok,
    }
}

/// Opens an authenticated connection, through the jump host chain if any.
pub async fn connect(req: ConnectRequest, interactive: bool) -> Result<Connection, TestOutcome> {
    Box::pin(connect_inner(req, interactive)).await
}

async fn connect_inner(req: ConnectRequest, interactive: bool) -> Result<Connection, TestOutcome> {
    let jump = match req.jump {
        Some(jump) => {
            let via = jump.address.clone();
            Some(
                connect(*jump, interactive)
                    .await
                    .map_err(|o| through_jump(o, &via))?,
            )
        }
        None => None,
    };
    let verdict = Arc::new(Mutex::new(None));
    let verifier = Verifier {
        host: req.address.clone(),
        port: req.port,
        known: req.known,
        accept_fingerprint: req.accept_fingerprint,
        replace_key: req.replace_key,
        verdict: verdict.clone(),
    };
    let config = Arc::new(if interactive {
        client::Config {
            inactivity_timeout: None,
            // A dead link is noticed within ~45 s, so the UI can reconnect.
            keepalive_interval: Some(Duration::from_secs(15)),
            keepalive_max: 3,
            // Keystrokes are tiny packets; Nagle would hold each one back.
            nodelay: true,
            // A forwarded client that stops reading (a paused download) holds up
            // the whole connection once its buffer is full, so give it room.
            channel_buffer_size: 1024,
            ..Default::default()
        }
    } else {
        client::Config {
            inactivity_timeout: Some(Duration::from_secs(30)),
            ..Default::default()
        }
    });

    let address = req.address.clone();
    let dial = async {
        match &jump {
            Some(j) => {
                let tunnel = j
                    .handle
                    .channel_open_direct_tcpip(
                        address.as_str(),
                        u32::from(req.port),
                        "127.0.0.1",
                        0,
                    )
                    .await?;
                client::connect_stream(config, tunnel.into_stream(), verifier).await
            }
            None => client::connect(config, (address.as_str(), req.port), verifier).await,
        }
    };
    let mut handle = match tokio::time::timeout(CONNECT_TIMEOUT, dial).await {
        Err(_) => {
            return Err(error(format!(
                "timed out after {}s",
                CONNECT_TIMEOUT.as_secs()
            )));
        }
        Ok(Ok(h)) => h,
        Ok(Err(e)) => {
            let seen = verdict.lock().unwrap_or_else(|e| e.into_inner()).clone();
            return Err(match seen {
                Some(KeyVerdict::Unknown {
                    fingerprint,
                    algorithm,
                }) => TestOutcome::UnknownHostKey {
                    fingerprint,
                    algorithm,
                    via: None,
                },
                Some(KeyVerdict::Changed {
                    fingerprint,
                    algorithm,
                }) => TestOutcome::HostKeyChanged {
                    fingerprint,
                    algorithm,
                    via: None,
                },
                Some(KeyVerdict::Failed(why)) => error(format!("host key check failed: {why}")),
                _ => error(e.to_string()),
            });
        }
    };

    let auth = authenticate(
        &mut handle,
        &req.user,
        req.credentials,
        &req.key_dirs,
        req.fallback_key_dirs,
    );
    match tokio::time::timeout(CONNECT_TIMEOUT * 2, auth).await {
        Err(_) => Err(error("authentication timed out".into())),
        Ok(Err(e)) => Err(error(e)),
        Ok(Ok(Err(tried))) => Err(TestOutcome::AuthFailed { tried }),
        Ok(Ok(Ok(auth_method))) => Ok(Connection {
            handle,
            auth_method,
            _jump: jump.map(Box::new),
        }),
    }
}

/// Connects, authenticates, runs `uname -srm`, and disconnects.
pub async fn test_connection(req: ConnectRequest) -> TestOutcome {
    let started = Instant::now();
    let conn = match connect(req, false).await {
        Ok(c) => c,
        Err(outcome) => return outcome,
    };
    let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    let server = tokio::time::timeout(EXEC_TIMEOUT, exec(&conn.handle, "uname -srm"))
        .await
        .ok()
        .flatten();
    let _ = conn
        .handle
        .disconnect(Disconnect::ByApplication, "", "en")
        .await;
    TestOutcome::Ok {
        latency_ms,
        auth_method: conn.auth_method,
        server,
    }
}

/// Output of an interactive shell.
pub enum ShellEvent {
    Data(Vec<u8>),
    /// The shell ended; no more events follow.
    Closed {
        exit_status: Option<u32>,
    },
}

/// A running interactive shell with a PTY.
pub struct ShellSession {
    writer: ChannelWriteHalf<client::Msg>,
    // Keeps the connection open for as long as the session lives.
    conn: Connection,
}

impl ShellSession {
    /// Opens a PTY shell on `conn`; `on_event` runs on a background task.
    pub async fn open(
        conn: Connection,
        cols: u32,
        rows: u32,
        on_event: impl Fn(ShellEvent) + Send + 'static,
    ) -> Result<Self, String> {
        let channel = conn
            .handle
            .channel_open_session()
            .await
            .map_err(|e| format!("could not open a session: {e}"))?;
        channel
            .request_pty(false, "xterm-256color", cols, rows, 0, 0, &[])
            .await
            .map_err(|e| format!("could not allocate a terminal: {e}"))?;
        channel
            .request_shell(false)
            .await
            .map_err(|e| format!("could not start a shell: {e}"))?;
        let (mut reader, writer) = channel.split();
        tokio::spawn(async move {
            let mut exit_status = None;
            while let Some(msg) = reader.wait().await {
                match msg {
                    ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. } => {
                        on_event(ShellEvent::Data(data.to_vec()));
                    }
                    ChannelMsg::ExitStatus { exit_status: s } => exit_status = Some(s),
                    ChannelMsg::Close => break,
                    _ => {}
                }
            }
            on_event(ShellEvent::Closed { exit_status });
        });
        Ok(Self { writer, conn })
    }

    /// The connection the shell runs on, for a command next to it.
    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    pub async fn write(&self, bytes: &[u8]) -> Result<(), String> {
        self.writer.data(bytes).await.map_err(|e| e.to_string())
    }

    pub async fn resize(&self, cols: u32, rows: u32) -> Result<(), String> {
        self.writer
            .window_change(cols, rows, 0, 0)
            .await
            .map_err(|e| e.to_string())
    }

    pub async fn close(&self) {
        let _ = self.writer.eof().await;
        let _ = self.writer.close().await;
    }
}

/// `Ok(Ok(method))` on success, `Ok(Err(tried))` when every method was refused.
async fn authenticate(
    handle: &mut Handle<Verifier>,
    user: &str,
    credentials: Credentials,
    key_dirs: &[PathBuf],
    fallback_key_dirs: Option<FallbackKeyDirs>,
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
            if let Some(method) = try_default_keys(handle, user, key_dirs, &mut tried).await? {
                return Ok(Ok(method));
            }
            if let Some(more) = fallback_key_dirs {
                let dirs = more();
                if let Some(method) = try_default_keys(handle, user, &dirs, &mut tried).await? {
                    return Ok(Ok(method));
                }
            }
        }
    }
    Ok(Err(tried))
}

async fn try_default_keys(
    handle: &mut Handle<Verifier>,
    user: &str,
    dirs: &[PathBuf],
    tried: &mut Vec<String>,
) -> Result<Option<String>, String> {
    for dir in dirs {
        for name in DEFAULT_KEYS {
            let path = dir.join(name);
            if !path.is_file() {
                continue;
            }
            match keys::load_secret_key(&path, None) {
                Ok(key) => {
                    if try_key(handle, user, key).await? {
                        return Ok(Some(format!("key {}", path.display())));
                    }
                    tried.push(format!("key {}", path.display()));
                }
                Err(e) => tried.push(format!("key {}: {}", path.display(), key_error(&e))),
            }
        }
    }
    Ok(None)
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
            replace_key: false,
            verdict: Arc::default(),
        }
    }

    #[test]
    fn unparsable_and_unrelated_lines_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        let fp = fingerprint(&key(KEY_A));
        let lines = format!(
            "@cert-authority *.example.com ssh-ed25519 {KEY_B}\n\
             example.com ecdsa-sha2-nistp256 not-base64!!\n\
             example.com sk-ssh-ed25519@openssh.com AAAAgarbage\n\
             other.org ssh-ed25519 {KEY_B}\n"
        );
        let v = verifier(dir.path(), Some(&lines), Some(fp));
        assert_eq!(v.decide(&key(KEY_A)), Ok(KeyVerdict::Trusted));
        assert!(dir.path().join("termly").join("known_hosts").exists());
    }

    #[test]
    fn hashed_wildcard_and_port_entries_match() {
        // `ssh-keygen -H` style entry for example.com, salt "salt-salt-salt-salt!".
        use hmac::{Hmac, KeyInit, Mac};
        let salt = b"salt-salt-salt-salt!";
        let mac = <Hmac<sha1::Sha1> as KeyInit>::new_from_slice(salt)
            .unwrap()
            .chain_update(b"example.com")
            .finalize()
            .into_bytes();
        let b64 = |b: &[u8]| data_encoding::BASE64.encode(b);
        let hashed = format!("|1|{}|{} ssh-ed25519 {KEY_A}\n", b64(salt), b64(&mac));
        let dir = tempfile::tempdir().unwrap();
        let v = verifier(dir.path(), Some(&hashed), None);
        assert_eq!(v.decide(&key(KEY_A)), Ok(KeyVerdict::Trusted));

        assert!(hosts_match(
            "api.example.com",
            "*.example.com,!db.example.com"
        ));
        assert!(!hosts_match(
            "db.example.com",
            "*.example.com,!db.example.com"
        ));
        assert!(hosts_match("[h.io]:2222", "[h.io]:2222"));
        assert!(!hosts_match("h.io", "[h.io]:2222"));
    }

    #[test]
    fn revoked_key_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let fp = fingerprint(&key(KEY_A));
        let lines = format!("@revoked * ssh-ed25519 {KEY_A}\n");
        let v = verifier(dir.path(), Some(&lines), Some(fp));
        assert!(matches!(
            v.decide(&key(KEY_A)),
            Ok(KeyVerdict::Changed { .. })
        ));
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
    fn replaced_key_is_trusted_without_touching_the_user_file() {
        let dir = tempfile::tempdir().unwrap();
        let line = format!("example.com ssh-ed25519 {KEY_A}\n");
        let mut v = verifier(dir.path(), Some(&line), Some(fingerprint(&key(KEY_B))));
        v.replace_key = true;
        assert_eq!(v.decide(&key(KEY_B)), Ok(KeyVerdict::Trusted));
        let user = std::fs::read_to_string(dir.path().join("user_known_hosts")).unwrap();
        assert_eq!(user, line);

        // Next time the new key is trusted on its own, the old one is not.
        let again = verifier(dir.path(), None, None);
        assert_eq!(again.decide(&key(KEY_B)), Ok(KeyVerdict::Trusted));
    }

    #[test]
    fn replacing_drops_the_old_key_from_termly_file() {
        let dir = tempfile::tempdir().unwrap();
        let termly = dir.path().join("termly").join("known_hosts");
        std::fs::create_dir_all(termly.parent().unwrap()).unwrap();
        let other = format!("other.org ssh-ed25519 {KEY_A}\n");
        std::fs::write(&termly, format!("example.com ssh-ed25519 {KEY_A}\n{other}")).unwrap();

        let mut v = verifier(dir.path(), None, Some(fingerprint(&key(KEY_B))));
        v.replace_key = true;
        assert_eq!(v.decide(&key(KEY_B)), Ok(KeyVerdict::Trusted));
        let text = std::fs::read_to_string(&termly).unwrap();
        assert!(text.starts_with(&other), "{text}");
        assert!(!text.contains(&format!("example.com ssh-ed25519 {KEY_A}")));

        let old = verifier(dir.path(), None, None);
        assert!(matches!(
            old.decide(&key(KEY_A)),
            Ok(KeyVerdict::Changed { .. })
        ));
    }

    #[test]
    fn revoked_key_is_never_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let lines = format!("@revoked * ssh-ed25519 {KEY_A}\n");
        let mut v = verifier(dir.path(), Some(&lines), Some(fingerprint(&key(KEY_A))));
        v.replace_key = true;
        assert!(matches!(
            v.decide(&key(KEY_A)),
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
            via: None,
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

    fn request(known: &Arc<KnownHosts>, accept: Option<String>) -> ConnectRequest {
        ConnectRequest {
            address: "github.com".into(),
            port: 22,
            user: "git".into(),
            credentials: Credentials::Password("x".into()),
            known: known.clone(),
            key_dirs: vec![],
            fallback_key_dirs: None,
            accept_fingerprint: accept,
            replace_key: false,
            jump: None,
        }
    }

    #[tokio::test(flavor = "current_thread")]
    #[ignore = "needs network"]
    async fn live_github_host_key_flow() {
        let dir = tempfile::tempdir().unwrap();
        let known = Arc::new(KnownHosts {
            user_file: None,
            termly_file: dir.path().join("known_hosts"),
        });
        let first = test_connection(request(&known, None)).await;
        let TestOutcome::UnknownHostKey { fingerprint, .. } = first else {
            panic!("expected unknown host key, got {first:?}");
        };
        let second = test_connection(request(&known, Some(fingerprint))).await;
        assert!(
            matches!(second, TestOutcome::AuthFailed { .. }),
            "{second:?}"
        );
        let third = test_connection(request(&known, None)).await;
        assert!(matches!(third, TestOutcome::AuthFailed { .. }), "{third:?}");
    }
}

/// End-to-end shell session against an in-process russh server.
#[cfg(test)]
pub(crate) mod shell_loopback {
    use super::*;
    use russh::server::{self, Auth, Msg, Session};
    use russh::{Channel, ChannelId};
    use tokio::sync::mpsc;

    /// Throwaway host key used only by this test server.
    pub(crate) const HOST_KEY: &str = "-----BEGIN OPENSSH PRIVATE KEY-----
b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW
QyNTUxOQAAACD/7FCsiokDFy6nMpHGwQC2J5JaBarfB/uUQK48ELGoOAAAAJAbyUUxG8lF
MQAAAAtzc2gtZWQyNTUxOQAAACD/7FCsiokDFy6nMpHGwQC2J5JaBarfB/uUQK48ELGoOA
AAAEDMyx+Q8Gr3VaDmIem8fT4waerUhaZG7HnR+JyVG51iF//sUKyKiQMXLqcykcbBALYn
kloFqt8H+5RArjwQsag4AAAACXRlc3QtaG9zdAECAwQ=
-----END OPENSSH PRIVATE KEY-----";

    /// Command and the input collected for it so far.
    type PendingExec = (String, Vec<u8>);

    #[derive(Clone, Default)]
    pub(crate) struct Echo {
        sizes: Arc<Mutex<Vec<(u32, u32)>>>,
        /// Set by an exec request: input is collected and echoed on EOF.
        exec: Arc<Mutex<Option<PendingExec>>>,
        /// Jump-host channels; their data belongs to the forwarded stream.
        forwarded: Arc<Mutex<Vec<ChannelId>>>,
    }

    impl server::Handler for Echo {
        type Error = russh::Error;

        async fn auth_password(&mut self, _: &str, password: &str) -> Result<Auth, Self::Error> {
            Ok(if password == "pw" {
                Auth::Accept
            } else {
                Auth::reject()
            })
        }

        /// Acts as a jump host: forwards the channel to a local TCP port.
        async fn channel_open_direct_tcpip(
            &mut self,
            channel: Channel<Msg>,
            host: &str,
            port: u32,
            _: &str,
            _: u32,
            reply: server::ChannelOpenHandle,
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            let Ok(mut tcp) = tokio::net::TcpStream::connect(format!("{host}:{port}")).await else {
                reply.reject(ChannelOpenFailure::ConnectFailed).await;
                return Ok(());
            };
            self.forwarded.lock().unwrap().push(channel.id());
            reply.accept().await;
            tokio::spawn(async move {
                let mut stream = channel.into_stream();
                let _ = tokio::io::copy_bidirectional(&mut stream, &mut tcp).await;
            });
            Ok(())
        }

        async fn channel_open_session(
            &mut self,
            _: Channel<Msg>,
            reply: server::ChannelOpenHandle,
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            reply.accept().await;
            Ok(())
        }

        #[allow(clippy::too_many_arguments)]
        async fn pty_request(
            &mut self,
            _: ChannelId,
            _: &str,
            cols: u32,
            rows: u32,
            _: u32,
            _: u32,
            _: &[(russh::Pty, u32)],
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            self.sizes.lock().unwrap().push((cols, rows));
            Ok(())
        }

        async fn shell_request(
            &mut self,
            ch: ChannelId,
            s: &mut Session,
        ) -> Result<(), Self::Error> {
            s.data(ch, b"ready\r\n".to_vec())?;
            Ok(())
        }

        async fn window_change_request(
            &mut self,
            _: ChannelId,
            cols: u32,
            rows: u32,
            _: u32,
            _: u32,
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            self.sizes.lock().unwrap().push((cols, rows));
            Ok(())
        }

        async fn exec_request(
            &mut self,
            _: ChannelId,
            command: &[u8],
            _: &mut Session,
        ) -> Result<(), Self::Error> {
            let command = String::from_utf8_lossy(command).into_owned();
            *self.exec.lock().unwrap() = Some((command, Vec::new()));
            Ok(())
        }

        async fn channel_eof(&mut self, ch: ChannelId, s: &mut Session) -> Result<(), Self::Error> {
            if let Some((command, input)) = self.exec.lock().unwrap().take() {
                let mut out = format!("ran:{command}\n").into_bytes();
                out.extend_from_slice(&input);
                s.data(ch, out)?;
                s.extended_data(ch, 1, b"warn\n".to_vec())?;
                s.exit_status_request(ch, 3)?;
                s.eof(ch)?;
                s.close(ch)?;
            }
            Ok(())
        }

        async fn data(
            &mut self,
            ch: ChannelId,
            data: &[u8],
            s: &mut Session,
        ) -> Result<(), Self::Error> {
            if self.forwarded.lock().unwrap().contains(&ch) {
                return Ok(());
            }
            if let Some((_, input)) = self.exec.lock().unwrap().as_mut() {
                input.extend_from_slice(data);
                return Ok(());
            }
            if data == b"exit\n" {
                s.exit_status_request(ch, 0)?;
                s.close(ch)?;
            } else {
                s.data(ch, data.to_vec())?;
            }
            Ok(())
        }
    }

    async fn next_data(rx: &mut mpsc::UnboundedReceiver<ShellEvent>) -> Vec<u8> {
        match tokio::time::timeout(Duration::from_secs(5), rx.recv()).await {
            Ok(Some(ShellEvent::Data(d))) => d,
            _ => panic!("expected data"),
        }
    }

    /// Starts an echo server for one connection; returns its port and key fingerprint.
    pub(crate) async fn listen(echo: Echo) -> (u16, String) {
        let host_key = keys::decode_secret_key(HOST_KEY, None).unwrap();
        let fp = fingerprint(host_key.public_key());
        let config = Arc::new(server::Config {
            keys: vec![host_key],
            ..Default::default()
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let running = server::run_stream(config, socket, echo).await.unwrap();
            let _ = running.await;
        });
        (port, fp)
    }

    fn request(port: u16, accept: Option<String>, dir: &Path) -> ConnectRequest {
        ConnectRequest {
            address: "127.0.0.1".into(),
            port,
            user: "me".into(),
            credentials: Credentials::Password("pw".into()),
            known: Arc::new(KnownHosts {
                user_file: None,
                termly_file: dir.join("known_hosts"),
            }),
            key_dirs: vec![],
            fallback_key_dirs: None,
            accept_fingerprint: accept,
            replace_key: false,
            jump: None,
        }
    }

    impl Connection {
        /// Ends the connection and waits until it counts as closed.
        pub(crate) async fn disconnect(&self) {
            let _ = self
                .handle
                .disconnect(Disconnect::ByApplication, "", "en")
                .await;
            while !self.is_closed() {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        }
    }

    /// Starts the echo server and connects to it.
    pub(crate) async fn serve(echo: Echo, dir: &Path) -> Connection {
        let (port, fp) = listen(echo).await;
        connect_to(port, fp, dir).await
    }

    pub(crate) async fn connect_to(port: u16, fp: String, dir: &Path) -> Connection {
        let req = request(port, Some(fp), dir);
        let conn = connect(req, true).await.unwrap_or_else(|o| panic!("{o:?}"));
        assert_eq!(conn.auth_method, "password");
        conn
    }

    #[tokio::test(flavor = "current_thread")]
    async fn exec_with_stdin_and_output_limit() {
        let dir = tempfile::tempdir().unwrap();
        let conn = serve(Echo::default(), dir.path()).await;
        let out = conn
            .run("cat > /tmp/x", Some(b"hello"), 1024)
            .await
            .unwrap();
        assert_eq!(out.stdout, "ran:cat > /tmp/x\nhello");
        assert_eq!(out.stderr, "warn\n");
        assert_eq!(out.exit_status, Some(3));
        assert!(!out.truncated);

        let cut = conn.run("ls", None, 4).await.unwrap();
        assert_eq!(cut.stdout, "ran:");
        assert!(cut.truncated);
        assert!(!conn.is_closed());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn connects_through_a_jump_host() {
        let dir = tempfile::tempdir().unwrap();
        let (target_port, fp) = listen(Echo::default()).await;
        let (jump_port, _) = listen(Echo::default()).await;

        // First attempt: the jump host's key is unknown and reported as such.
        let mut req = request(target_port, None, dir.path());
        req.jump = Some(Box::new(request(jump_port, None, dir.path())));
        match connect(req, false).await {
            Err(TestOutcome::UnknownHostKey { via, .. }) => {
                assert_eq!(via.as_deref(), Some("127.0.0.1"));
            }
            other => panic!("expected the jump host's key, got {:?}", other.err()),
        }

        let (target_port, _) = listen(Echo::default()).await;
        let (jump_port, _) = listen(Echo::default()).await;
        let mut req = request(target_port, Some(fp.clone()), dir.path());
        req.jump = Some(Box::new(request(jump_port, Some(fp), dir.path())));
        let conn = connect(req, false)
            .await
            .unwrap_or_else(|o| panic!("{o:?}"));
        let out = conn.run("hostname", None, 1024).await.unwrap();
        assert_eq!(out.stdout, "ran:hostname\n");
        assert!(!conn.is_closed());
    }

    #[tokio::test(flavor = "current_thread")]
    async fn shell_echo_resize_and_exit() {
        let dir = tempfile::tempdir().unwrap();
        let echo = Echo::default();
        let sizes = echo.sizes.clone();
        let conn = serve(echo, dir.path()).await;

        let (tx, mut rx) = mpsc::unbounded_channel();
        let shell = ShellSession::open(conn, 80, 24, move |e| {
            let _ = tx.send(e);
        })
        .await
        .unwrap();

        assert_eq!(next_data(&mut rx).await, b"ready\r\n");
        shell.write(b"hello").await.unwrap();
        assert_eq!(next_data(&mut rx).await, b"hello");
        shell.resize(120, 40).await.unwrap();
        shell.write(b"exit\n").await.unwrap();
        match tokio::time::timeout(Duration::from_secs(5), rx.recv()).await {
            Ok(Some(ShellEvent::Closed { exit_status })) => assert_eq!(exit_status, Some(0)),
            _ => panic!("expected close"),
        }
        assert_eq!(*sizes.lock().unwrap(), vec![(80, 24), (120, 40)]);
    }
}
