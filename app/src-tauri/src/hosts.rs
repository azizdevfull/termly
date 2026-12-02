//! Tauri commands for managing hosts. Secrets go in, never come back out.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;
use termly_core::ssh::{self, ConnectRequest, Credentials, KnownHosts, TestOutcome};
use termly_core::{
    AuthMethod, Host, HostStore, PermissionLevel, SecretKind, SecretStore, secret_key, ssh_config,
};

pub struct AppState {
    pub hosts: HostStore,
    pub secrets: Box<dyn SecretStore>,
    pub home: Option<PathBuf>,
    pub known_hosts: Arc<KnownHosts>,
    /// Private keys imported into the app (phones have no ~/.ssh).
    pub keys_dir: PathBuf,
}

type CmdResult<T> = Result<T, String>;

/// Largest private key file accepted by `key_import`.
const MAX_KEY_SIZE: usize = 64 * 1024;

/// Saves a private key the user picked into the app's own folder and
/// returns its path, for the host's "Private key" field.
#[tauri::command]
pub fn key_import(state: State<'_, AppState>, name: String, content: String) -> CmdResult<String> {
    if content.len() > MAX_KEY_SIZE {
        return Err("That file is too large to be a private key".into());
    }
    if !content.contains("PRIVATE KEY-----") {
        return Err("That file is not a private key (expected an OpenSSH or PEM key)".into());
    }
    let stem: String = Path::new(&name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("key")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .take(60)
        .collect();
    let stem = if stem.is_empty() || stem.starts_with('.') {
        format!("key{stem}")
    } else {
        stem
    };
    std::fs::create_dir_all(&state.keys_dir).map_err(|e| e.to_string())?;
    let mut path = state.keys_dir.join(&stem);
    for n in 2.. {
        if !path.exists() {
            break;
        }
        path = state.keys_dir.join(format!("{stem}-{n}"));
    }
    write_private(&path, content.as_bytes()).map_err(|e| format!("could not save the key: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// Writes a file only the current user can read.
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

/// Host as the UI sees it: no secret values, only whether one is stored.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostView {
    #[serde(flatten)]
    host: Host,
    has_password: bool,
    has_passphrase: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInput {
    /// Absent for a new host.
    id: Option<String>,
    alias: String,
    address: String,
    port: u16,
    user: String,
    auth: AuthMethod,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    permission: PermissionLevel,
    #[serde(default)]
    folder: Option<String>,
    #[serde(default)]
    jump: Option<String>,
    /// `None` keeps the stored password; `Some` replaces it.
    password: Option<String>,
    /// `None` keeps the stored passphrase; `Some("")` removes it.
    passphrase: Option<String>,
}

fn view(state: &AppState, host: Host) -> HostView {
    let has = |kind| state.secrets.get(&secret_key(&host.id, kind)).is_some();
    HostView {
        has_password: has(SecretKind::Password),
        has_passphrase: has(SecretKind::Passphrase),
        host,
    }
}

fn set_secret(state: &AppState, id: &str, kind: SecretKind, value: Option<&str>) -> CmdResult<()> {
    state
        .secrets
        .set(&secret_key(id, kind), value)
        .map_err(|e| format!("Host saved, but the keychain refused the secret: {e}"))
}

/// Resolves a leading `~` in a key path, so `~/.ssh/id_ed25519` works on every OS.
fn expand_key_path(auth: AuthMethod, home: Option<&Path>) -> AuthMethod {
    let AuthMethod::PrivateKey { path } = auth else {
        return auth;
    };
    let text = path.to_string_lossy();
    let rest = text.strip_prefix("~/").or_else(|| text.strip_prefix("~\\"));
    let path = match (rest, home) {
        (Some(rest), Some(home)) => home.join(rest.trim()),
        _ => PathBuf::from(text.trim()),
    };
    AuthMethod::PrivateKey { path }
}

#[tauri::command]
pub fn hosts_list(state: State<'_, AppState>) -> Vec<HostView> {
    let mut hosts = state.hosts.list();
    hosts.sort_by_key(|h| h.alias.to_lowercase());
    hosts.into_iter().map(|h| view(&state, h)).collect()
}

#[tauri::command]
pub fn host_save(state: State<'_, AppState>, input: HostInput) -> CmdResult<HostView> {
    let host = Host {
        id: input.id.unwrap_or_else(termly_core::new_host_id),
        alias: input.alias.trim().to_owned(),
        address: input.address.trim().to_owned(),
        port: input.port,
        user: input.user.trim().to_owned(),
        auth: expand_key_path(input.auth, state.home.as_deref()),
        tags: input.tags,
        permission: input.permission,
        folder: termly_core::normalize_folder(input.folder.as_deref()),
        jump: input.jump.filter(|j| !j.trim().is_empty()),
    };
    if let Some(jump) = &host.jump {
        jump_chain(&state, jump, Some(&host.id))?;
    }
    let host = state.hosts.save(host).map_err(|e| e.to_string())?;

    // Drop secrets the chosen auth method no longer uses.
    match &host.auth {
        AuthMethod::Password => {
            if let Some(pw) = input.password.as_deref() {
                set_secret(&state, &host.id, SecretKind::Password, Some(pw))?;
            }
            set_secret(&state, &host.id, SecretKind::Passphrase, None)?;
        }
        AuthMethod::PrivateKey { .. } => {
            if let Some(pp) = input.passphrase.as_deref() {
                let value = (!pp.is_empty()).then_some(pp);
                set_secret(&state, &host.id, SecretKind::Passphrase, value)?;
            }
            set_secret(&state, &host.id, SecretKind::Password, None)?;
        }
        AuthMethod::Agent => {
            set_secret(&state, &host.id, SecretKind::Password, None)?;
            set_secret(&state, &host.id, SecretKind::Passphrase, None)?;
        }
    }
    Ok(view(&state, host))
}

#[tauri::command]
pub fn host_delete(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.hosts.delete(&id).map_err(|e| e.to_string())?;
    // The host is gone either way; a stale keychain entry is only clutter.
    for kind in [SecretKind::Password, SecretKind::Passphrase] {
        let _ = state.secrets.set(&secret_key(&id, kind), None);
    }
    Ok(())
}

/// Moves hosts into a folder; `None` or blank puts them at the top level.
#[tauri::command]
pub fn hosts_move(
    state: State<'_, AppState>,
    ids: Vec<String>,
    folder: Option<String>,
) -> CmdResult<usize> {
    state
        .hosts
        .move_to(&ids, folder.as_deref())
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct ImportResult {
    added: usize,
    /// Aliases that already existed.
    existing: Vec<String>,
    /// Entries that could not be read, with the reason.
    invalid: Vec<String>,
    path: String,
}

#[tauri::command]
pub fn ssh_config_import(state: State<'_, AppState>) -> CmdResult<ImportResult> {
    let home = state
        .home
        .as_ref()
        .ok_or("Could not find your home folder")?;
    let path = home.join(".ssh").join("config");
    let text = match std::fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(format!("No SSH config found at {}", path.display()));
        }
        Err(e) => return Err(format!("Could not read {}: {e}", path.display())),
    };
    let user = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .unwrap_or_else(|_| "root".to_owned());
    let mut parsed = ssh_config::parse(&text, home, &user, termly_core::new_host_id);
    // A jump to an alias that is already saved points at the saved host.
    let saved = state.hosts.list();
    let aliases: Vec<(String, String)> = parsed
        .hosts
        .iter()
        .map(|h| (h.id.clone(), h.alias.clone()))
        .collect();
    for host in &mut parsed.hosts {
        let Some(jump) = &host.jump else { continue };
        let alias = aliases.iter().find(|(id, _)| id == jump).map(|(_, a)| a);
        if let Some(existing) = alias.and_then(|a| saved.iter().find(|s| &s.alias == a)) {
            host.jump = Some(existing.id.clone());
        }
    }
    let report = state
        .hosts
        .import(parsed.hosts)
        .map_err(|e| e.to_string())?;
    Ok(ImportResult {
        added: report.added,
        existing: report.skipped,
        invalid: parsed.skipped,
        path: path.display().to_string(),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestInput {
    /// Set when testing a saved host: stored secrets fill in missing ones.
    id: Option<String>,
    address: String,
    port: u16,
    user: String,
    auth: AuthMethod,
    password: Option<String>,
    passphrase: Option<String>,
    /// Fingerprint the user approved after a previous `unknown-host-key`.
    accept_fingerprint: Option<String>,
    /// The approved key replaces a changed one (`host-key-changed`).
    #[serde(default)]
    replace_key: bool,
    #[serde(default)]
    jump: Option<String>,
}

/// Builds a connect request; typed secrets win over stored ones.
/// Password and passphrase typed in the host dialog, used before stored ones.
pub type Typed = (Option<String>, Option<String>);

/// A server key fingerprint the user approved, and whether it replaces a
/// different key on record.
pub type Approval = (Option<String>, bool);

/// Most jump hosts in a chain (`a` via `b` via `c` …).
const MAX_JUMPS: usize = 4;

/// The saved hosts to go through, nearest to this computer last; checks
/// that each exists and that the chain has no loop.
fn jump_chain(state: &AppState, first: &str, target: Option<&str>) -> CmdResult<Vec<Host>> {
    let mut chain: Vec<Host> = Vec::new();
    let mut next = Some(first.to_owned());
    while let Some(id) = next {
        if target == Some(id.as_str()) || chain.iter().any(|h| h.id == id) {
            return Err("The jump hosts form a loop".into());
        }
        if chain.len() == MAX_JUMPS {
            return Err(format!("At most {MAX_JUMPS} jump hosts in a row"));
        }
        let host = state
            .hosts
            .get(&id)
            .ok_or("The jump host was removed; pick another one")?;
        next = host.jump.clone();
        chain.push(host);
    }
    Ok(chain)
}

pub fn connect_request(
    state: &AppState,
    id: Option<&str>,
    target: (&str, u16, &str),
    auth: AuthMethod,
    typed: Typed,
    approval: Approval,
    jump: Option<&str>,
) -> CmdResult<ConnectRequest> {
    let (typed_password, typed_passphrase) = typed;
    let (accept_fingerprint, replace_key) = approval;
    let mut via = None;
    if let Some(first) = jump {
        // Build from the far end: the last hop connects directly.
        for hop in jump_chain(state, first, id)?.into_iter().rev() {
            let mut req = connect_request(
                state,
                Some(&hop.id),
                (&hop.address, hop.port, &hop.user),
                hop.auth.clone(),
                (None, None),
                (accept_fingerprint.clone(), replace_key),
                None,
            )
            .map_err(|e| format!("jump host {}: {e}", hop.alias))?;
            req.jump = via.take();
            via = Some(Box::new(req));
        }
    }
    let stored = |kind| id.and_then(|id| state.secrets.get(&secret_key(id, kind)));
    let credentials = match expand_key_path(auth, state.home.as_deref()) {
        AuthMethod::Password => Credentials::Password(
            typed_password
                .filter(|p| !p.is_empty())
                .or_else(|| stored(SecretKind::Password))
                .ok_or("Enter the password first")?,
        ),
        AuthMethod::PrivateKey { path } => Credentials::Key {
            path,
            passphrase: typed_passphrase
                .filter(|p| !p.is_empty())
                .or_else(|| stored(SecretKind::Passphrase)),
        },
        AuthMethod::Agent => Credentials::AgentOrDefaultKeys,
    };
    let (address, port, user) = target;
    Ok(ConnectRequest {
        address: address.trim().to_owned(),
        port,
        user: user.trim().to_owned(),
        credentials,
        known: state.known_hosts.clone(),
        key_dirs: state.home.iter().map(|h| h.join(".ssh")).collect(),
        fallback_key_dirs: Some(Box::new(crate::wsl::ssh_dirs)),
        accept_fingerprint,
        replace_key,
        jump: via,
    })
}

#[tauri::command]
pub async fn host_test(state: State<'_, AppState>, input: TestInput) -> CmdResult<TestOutcome> {
    let req = connect_request(
        &state,
        input.id.as_deref(),
        (&input.address, input.port, &input.user),
        input.auth,
        (input.password, input.passphrase),
        (input.accept_fingerprint, input.replace_key),
        input.jump.as_deref().filter(|j| !j.is_empty()),
    )?;
    Ok(ssh::test_connection(req).await)
}
