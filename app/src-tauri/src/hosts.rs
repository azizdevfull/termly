//! Tauri commands for managing hosts. Secrets go in, never come back out.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};
use termly_core::ssh::{self, ConnectRequest, Credentials, KnownHosts, TestOutcome};
use termly_core::{
    AuthMethod, Host, HostStore, PermissionLevel, SecretKind, SecretStore, SudoMode, secret_key,
    ssh_config,
};

pub struct AppState {
    pub hosts: HostStore,
    pub secrets: Box<dyn SecretStore>,
    pub home: Option<PathBuf>,
    pub known_hosts: Arc<KnownHosts>,
    pub unlock: crate::unlock::Unlock,
}

type CmdResult<T> = Result<T, String>;

/// Host as the UI sees it: no secret values, only whether one is stored.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostView {
    #[serde(flatten)]
    host: Host,
    has_password: bool,
    has_passphrase: bool,
    has_sudo_password: bool,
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
    #[serde(default)]
    sudo: SudoMode,
    /// For `SudoMode::Password`: `None` keeps the stored one; `Some` replaces it.
    sudo_password: Option<String>,
}

fn view(state: &AppState, host: Host) -> HostView {
    let has = |kind| state.secrets.has(&secret_key(&host.id, kind));
    HostView {
        has_password: has(SecretKind::Password),
        has_passphrase: has(SecretKind::Passphrase),
        has_sudo_password: has(SecretKind::SudoPassword),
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
    let id = input.id.unwrap_or_else(termly_core::new_host_id);
    let host = Host {
        // The host editor does not show port forwards; keep them.
        forwards: state.hosts.get(&id).map_or_else(Vec::new, |h| h.forwards),
        id,
        alias: input.alias.trim().to_owned(),
        address: input.address.trim().to_owned(),
        port: input.port,
        user: input.user.trim().to_owned(),
        auth: expand_key_path(input.auth, state.home.as_deref()),
        tags: input.tags,
        permission: input.permission,
        folder: termly_core::normalize_folder(input.folder.as_deref()),
        jump: input.jump.filter(|j| !j.trim().is_empty()),
        sudo: input.sudo,
    };
    if let Some(jump) = &host.jump {
        jump_chain(&state, jump, Some(&host.id))?;
    }
    let sudo_password = input.sudo_password.filter(|p| !p.is_empty());
    if host.sudo == SudoMode::Password {
        if sudo_password
            .as_deref()
            .is_some_and(|p| p.contains(['\n', '\r']))
        {
            return Err("The sudo password cannot contain a line break".into());
        }
        let stored = state
            .secrets
            .get(&secret_key(&host.id, SecretKind::SudoPassword))
            .is_some();
        if sudo_password.is_none() && !stored {
            return Err("Enter the sudo password, or choose another sudo option".into());
        }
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
    if host.sudo == SudoMode::Password {
        if let Some(pw) = sudo_password.as_deref() {
            set_secret(&state, &host.id, SecretKind::SudoPassword, Some(pw))?;
        }
    } else {
        set_secret(&state, &host.id, SecretKind::SudoPassword, None)?;
    }
    Ok(view(&state, host))
}

#[tauri::command]
pub fn host_delete(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<()> {
    state.hosts.delete(&id).map_err(|e| e.to_string())?;
    crate::tunnels::close_host(&app, &id);
    // The host is gone either way; a stale keychain entry is only clutter.
    for kind in [
        SecretKind::Password,
        SecretKind::Passphrase,
        SecretKind::SudoPassword,
    ] {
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

/// The password `sudo` gets on this host; `None` when it is set to work
/// without one.
pub fn sudo_password(state: &AppState, host_id: &str) -> CmdResult<Option<String>> {
    let host = state.hosts.get(host_id).ok_or("the host was removed")?;
    let kind = match host.sudo {
        SudoMode::NoPassword => return Ok(None),
        SudoMode::LoginPassword => SecretKind::Password,
        SudoMode::Password => SecretKind::SudoPassword,
    };
    let key = secret_key(host_id, kind);
    let missing =
        "no sudo password is saved for this host; set it in the host's settings in Termly";
    if !state.secrets.has(&key) {
        return Err(missing.into());
    }
    state.unlock.ensure(&crate::i18n::trf!(
        "use the sudo password for {}",
        "{} uchun sudo parolini ishlatish",
        host.alias
    ))?;
    let password = state.secrets.get(&key).ok_or(missing)?;
    if password.contains(['\n', '\r']) {
        return Err("the saved sudo password contains a line break".into());
    }
    Ok(Some(password))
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
    let (address, port, user) = target;
    let stored = |typed: Option<String>, kind| -> CmdResult<Option<String>> {
        if let Some(typed) = typed.filter(|p| !p.is_empty()) {
            return Ok(Some(typed));
        }
        let Some(key) = id.map(|id| secret_key(id, kind)) else {
            return Ok(None);
        };
        if !state.secrets.has(&key) {
            return Ok(None);
        }
        state.unlock.ensure(&crate::i18n::trf!(
            "use the saved password for {user}@{address}",
            "{user}@{address} uchun saqlangan parolni ishlatish"
        ))?;
        Ok(state.secrets.get(&key))
    };
    let credentials = match expand_key_path(auth, state.home.as_deref()) {
        AuthMethod::Password => Credentials::Password(
            stored(typed_password, SecretKind::Password)?.ok_or("Enter the password first")?,
        ),
        AuthMethod::PrivateKey { path } => Credentials::Key {
            path,
            passphrase: stored(typed_passphrase, SecretKind::Passphrase)?,
        },
        AuthMethod::Agent => Credentials::AgentOrDefaultKeys,
    };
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
