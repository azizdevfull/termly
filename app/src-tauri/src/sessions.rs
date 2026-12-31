//! Interactive terminal sessions. Output streams to the UI over a Tauri
//! channel as raw bytes; input, resizes and close come back as commands.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, State};
use termly_core::ssh::{self, ShellEvent, ShellSession, TestOutcome};

use crate::hosts::{AppState, connect_request};

#[derive(Default)]
pub struct Sessions(Mutex<HashMap<String, Open>>);

struct Open {
    host_id: String,
    shell: Arc<ShellSession>,
}

impl Sessions {
    fn get(&self, id: &str) -> Result<Arc<ShellSession>, String> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(id)
            .map(|o| o.shell.clone())
            .ok_or_else(|| "session is closed".to_owned())
    }

    fn remove(&self, id: &str) -> Option<Arc<ShellSession>> {
        let open = self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
        open.map(|o| o.shell)
    }

    /// Open terminals with a live connection, with their hosts.
    pub fn live(&self) -> Vec<(String, Arc<ShellSession>)> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .values()
            .filter(|o| !o.shell.connection().is_closed())
            .map(|o| (o.host_id.clone(), o.shell.clone()))
            .collect()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenInput {
    host_id: String,
    cols: u32,
    rows: u32,
    accept_fingerprint: Option<String>,
    /// The approved key replaces a changed one (`host-key-changed`).
    #[serde(default)]
    replace_key: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    session_id: String,
    auth_method: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum SessionStatus {
    #[serde(rename_all = "camelCase")]
    Closed { exit_status: Option<u32> },
}

/// Opens a shell on a saved host. Errors are `TestOutcome` failures, so the
/// UI can show the same host-key prompt as the connection test.
#[tauri::command]
pub async fn session_open(
    app: AppHandle,
    state: State<'_, AppState>,
    sessions: State<'_, Sessions>,
    input: OpenInput,
    on_data: Channel<InvokeResponseBody>,
    on_status: Channel<SessionStatus>,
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
    let auth_method = conn.auth_method.clone();

    let session_id = termly_core::new_host_id();
    let id = session_id.clone();
    let shell = ShellSession::open(conn, input.cols, input.rows, move |event| match event {
        ShellEvent::Data(bytes) => {
            let _ = on_data.send(InvokeResponseBody::Raw(bytes));
        }
        ShellEvent::Closed { exit_status } => {
            app.state::<Sessions>().remove(&id);
            let _ = on_status.send(SessionStatus::Closed { exit_status });
        }
    })
    .await
    .map_err(fail)?;

    sessions.0.lock().unwrap_or_else(|e| e.into_inner()).insert(
        session_id.clone(),
        Open {
            host_id: host.id,
            shell: Arc::new(shell),
        },
    );
    Ok(Opened {
        session_id,
        auth_method,
    })
}

#[tauri::command]
pub async fn session_write(
    sessions: State<'_, Sessions>,
    id: String,
    data: String,
) -> Result<(), String> {
    let shell = sessions.get(&id)?;
    shell.write(data.as_bytes()).await
}

#[tauri::command]
pub async fn session_resize(
    sessions: State<'_, Sessions>,
    id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    let shell = sessions.get(&id)?;
    shell.resize(cols, rows).await
}

#[tauri::command]
pub async fn session_close(sessions: State<'_, Sessions>, id: String) -> Result<(), String> {
    if let Some(shell) = sessions.remove(&id) {
        shell.close().await;
    }
    Ok(())
}
