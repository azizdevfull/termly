//! The file manager: SFTP sessions on saved hosts, this computer's files, and
//! transfers between the two with progress the UI can show and cancel.
//!
//! These commands act for the person at the keyboard, not for agents: agents
//! move files only through the MCP tools and their approvals.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use termly_core::sftp::{self, CANCELLED, Listing, Progress, SaveOutcome, Sftp, TextFile};
use termly_core::ssh::{self, TestOutcome};

use crate::hosts::{AppState, connect_request, sudo_password};

type CmdResult<T> = Result<T, String>;

/// Shortest gap between two progress events of one transfer.
const PROGRESS_EVERY: Duration = Duration::from_millis(120);

struct Session {
    host_id: String,
    sftp: Arc<Sftp>,
}

#[derive(Default)]
pub struct Files {
    sessions: Mutex<HashMap<String, Session>>,
    transfers: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Files {
    fn get(&self, id: &str) -> CmdResult<Arc<Sftp>> {
        let mut sessions = lock(&self.sessions);
        match sessions.get(id) {
            Some(s) if s.sftp.is_closed() => {
                sessions.remove(id);
                Err("The connection was lost. Reconnect to go on.".into())
            }
            Some(s) => Ok(s.sftp.clone()),
            None => Err("The connection was closed. Reconnect to go on.".into()),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenInput {
    host_id: String,
    accept_fingerprint: Option<String>,
    #[serde(default)]
    replace_key: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    sftp_id: String,
    home: String,
}

/// Opens an SFTP session on a saved host. Errors are `TestOutcome` failures,
/// so the UI can show the same host-key prompt as a terminal.
#[tauri::command]
pub async fn sftp_open(
    state: State<'_, AppState>,
    files: State<'_, Files>,
    input: OpenInput,
) -> Result<Opened, TestOutcome> {
    let fail = |message: String| TestOutcome::Error { message };
    let host = state
        .hosts
        .get(&input.host_id)
        .ok_or_else(|| fail("host not found".into()))?;
    let req = connect_request(
        &state,
        Some(&host.id),
        (&host.address, host.port, &host.user),
        host.auth.clone(),
        (None, None),
        (input.accept_fingerprint, input.replace_key),
        host.jump.as_deref(),
    )
    .map_err(fail)?;
    let conn = ssh::connect(req, true).await?;
    let sftp = Sftp::open(conn).await.map_err(fail)?;
    let home = sftp.home().await.unwrap_or_else(|_| "/".into());
    let sftp_id = termly_core::new_host_id();
    lock(&files.sessions).insert(
        sftp_id.clone(),
        Session {
            host_id: host.id,
            sftp: Arc::new(sftp),
        },
    );
    Ok(Opened { sftp_id, home })
}

#[tauri::command]
pub async fn sftp_close(files: State<'_, Files>, id: String) -> CmdResult<()> {
    let session = lock(&files.sessions).remove(&id);
    if let Some(session) = session {
        session.sftp.close().await;
    }
    Ok(())
}

#[tauri::command]
pub async fn sftp_list(files: State<'_, Files>, id: String, path: String) -> CmdResult<Listing> {
    files.get(&id)?.list(&path).await
}

#[tauri::command]
pub async fn sftp_mkdir(
    files: State<'_, Files>,
    id: String,
    dir: String,
    name: String,
) -> CmdResult<()> {
    files.get(&id)?.mkdir(&dir, &name).await
}

#[tauri::command]
pub async fn sftp_rename(
    files: State<'_, Files>,
    id: String,
    dir: String,
    from: String,
    to: String,
) -> CmdResult<()> {
    files.get(&id)?.rename(&dir, &from, &to).await
}

#[tauri::command]
pub async fn sftp_remove(
    files: State<'_, Files>,
    id: String,
    dir: String,
    names: Vec<String>,
) -> CmdResult<()> {
    files.get(&id)?.remove(&dir, &names).await
}

/// Opens a small text file for the editor.
#[tauri::command]
pub async fn sftp_read_text(
    files: State<'_, Files>,
    id: String,
    path: String,
) -> CmdResult<TextFile> {
    files.get(&id)?.read_text(&path).await
}

/// Saves the editor's text unless the file changed since version `base`.
#[tauri::command]
pub async fn sftp_write_text(
    files: State<'_, Files>,
    id: String,
    path: String,
    text: String,
    base: Option<String>,
) -> CmdResult<SaveOutcome> {
    files
        .get(&id)?
        .write_text(&path, &text, base.as_deref())
        .await
}

/// Like `sftp_write_text`, as root with the host's sudo setting. The UI asks
/// the user before the first such save of a file.
#[tauri::command]
pub async fn sftp_write_text_root(
    state: State<'_, AppState>,
    files: State<'_, Files>,
    id: String,
    path: String,
    text: String,
    base: Option<String>,
) -> CmdResult<SaveOutcome> {
    let sftp = files.get(&id)?;
    let host_id = lock(&files.sessions).get(&id).map(|s| s.host_id.clone());
    let host_id = host_id.ok_or("The connection was closed. Reconnect to go on.")?;
    let password = sudo_password(&state, &host_id)?;
    sftp.write_text_as_root(&path, &text, base.as_deref(), password.as_deref())
        .await
}

// ---- This computer ---------------------------------------------------------

fn local_dir(state: &AppState, path: Option<String>) -> CmdResult<PathBuf> {
    match path.filter(|p| !p.trim().is_empty()) {
        Some(p) => Ok(PathBuf::from(p)),
        None => state
            .home
            .clone()
            .ok_or_else(|| "Could not find your home folder".to_owned()),
    }
}

/// Lists a folder on this computer; no path means the home folder.
#[tauri::command]
pub async fn local_list(state: State<'_, AppState>, path: Option<String>) -> CmdResult<Listing> {
    let dir = local_dir(&state, path)?;
    tauri::async_runtime::spawn_blocking(move || sftp::local_list(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn local_mkdir(state: State<'_, AppState>, dir: String, name: String) -> CmdResult<()> {
    sftp::local_mkdir(&local_dir(&state, Some(dir))?, &name)
}

#[tauri::command]
pub fn local_rename(
    state: State<'_, AppState>,
    dir: String,
    from: String,
    to: String,
) -> CmdResult<()> {
    sftp::local_rename(&local_dir(&state, Some(dir))?, &from, &to)
}

#[tauri::command]
pub async fn local_remove(
    state: State<'_, AppState>,
    dir: String,
    names: Vec<String>,
) -> CmdResult<()> {
    let dir = local_dir(&state, Some(dir))?;
    tauri::async_runtime::spawn_blocking(move || sftp::local_remove(&dir, &names))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn local_read_text(path: PathBuf) -> CmdResult<TextFile> {
    tauri::async_runtime::spawn_blocking(move || sftp::local_read_text(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn local_write_text(
    path: PathBuf,
    text: String,
    base: Option<String>,
) -> CmdResult<SaveOutcome> {
    tauri::async_runtime::spawn_blocking(move || {
        sftp::local_write_text(&path, &text, base.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---- Transfers -------------------------------------------------------------

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Upload,
    Download,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferInput {
    sftp_id: String,
    direction: Direction,
    local_dir: String,
    remote_dir: String,
    names: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum TransferEvent {
    Progress {
        done: u64,
        total: u64,
        current: String,
    },
    Done {
        bytes: u64,
    },
    Cancelled,
    Failed {
        message: String,
    },
}

/// Starts copying `names` between the two folders; returns the transfer id.
/// Progress, the end and any error arrive on `on_event`.
#[tauri::command]
pub fn transfer_start(
    app: AppHandle,
    files: State<'_, Files>,
    input: TransferInput,
    on_event: Channel<TransferEvent>,
) -> CmdResult<String> {
    let sftp = files.get(&input.sftp_id)?;
    if input.names.is_empty() {
        return Err("Nothing to copy".into());
    }
    for name in &input.names {
        sftp::check_name(name)?;
    }
    let id = termly_core::new_host_id();
    let cancel = Arc::new(AtomicBool::new(false));
    lock(&files.transfers).insert(id.clone(), cancel.clone());

    let transfer_id = id.clone();
    tauri::async_runtime::spawn(async move {
        let last = Mutex::new(None::<Instant>);
        let events = on_event.clone();
        let report = move |done: u64, total: u64, current: &str| {
            let mut last = lock(&last);
            let now = Instant::now();
            // The first and last steps always go out; the rest at most every 120 ms.
            if done != total && done != 0 && last.is_some_and(|t| now - t < PROGRESS_EVERY) {
                return;
            }
            *last = Some(now);
            let _ = events.send(TransferEvent::Progress {
                done,
                total,
                current: current.to_owned(),
            });
        };
        let progress = Progress {
            cancel: &cancel,
            report: &report,
        };
        let local = PathBuf::from(&input.local_dir);
        let result = match input.direction {
            Direction::Download => {
                sftp.download(&input.remote_dir, &input.names, &local, &progress)
                    .await
            }
            Direction::Upload => {
                sftp.upload(&local, &input.names, &input.remote_dir, &progress)
                    .await
            }
        };
        let event = match result {
            Ok(bytes) => TransferEvent::Done { bytes },
            Err(e) if e == CANCELLED => TransferEvent::Cancelled,
            Err(message) => TransferEvent::Failed { message },
        };
        let _ = on_event.send(event);
        lock(&app.state::<Files>().transfers).remove(&transfer_id);
    });
    Ok(id)
}

#[tauri::command]
pub fn transfer_cancel(files: State<'_, Files>, id: String) {
    if let Some(cancel) = lock(&files.transfers).get(&id) {
        cancel.store(true, Ordering::Relaxed);
    }
}
