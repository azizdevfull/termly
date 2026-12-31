//! Health of the hosts, for the health page. It must not weigh on servers:
//! an open connection is reused, and a new one is made only when the user
//! asks for this host, then closed right away.

use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager};
use termly_core::health::{self, Health};
use termly_core::ssh::{Connection, ShellSession, TestOutcome};

use crate::mcp::McpState;
use crate::sessions::Sessions;

const TIMEOUT: Duration = Duration::from_secs(5);

/// A connection that something else opened and keeps.
enum Live {
    Agent(Arc<Connection>),
    Terminal(Arc<ShellSession>),
}

impl Live {
    fn connection(&self) -> &Connection {
        match self {
            Self::Agent(c) => c,
            Self::Terminal(s) => s.connection(),
        }
    }
}

fn live(app: &AppHandle) -> Vec<(String, Live)> {
    let agents = app.state::<McpState>().live_connections();
    let terminals = app.state::<Sessions>().live();
    agents
        .into_iter()
        .map(|(id, c)| (id, Live::Agent(c)))
        .chain(terminals.into_iter().map(|(id, s)| (id, Live::Terminal(s))))
        .collect()
}

/// Nobody is looking: the window is in the tray or minimized. The page cannot
/// always tell by itself.
fn unseen(app: &AppHandle) -> bool {
    crate::background::in_background(app)
        || app
            .get_webview_window("main")
            .is_some_and(|w| w.is_minimized().unwrap_or(false))
}

/// Hosts that can be read without a new login; none while nobody is looking.
#[tauri::command]
pub fn health_connected(app: AppHandle) -> Vec<String> {
    if unseen(&app) {
        return Vec::new();
    }
    let mut ids: Vec<String> = live(&app).into_iter().map(|(id, _)| id).collect();
    ids.sort();
    ids.dedup();
    ids
}

async fn read(conn: &Connection, units: bool) -> Result<Health, TestOutcome> {
    let fail = |message: String| TestOutcome::Error { message };
    let command = health::command(units);
    let out = tokio::time::timeout(TIMEOUT, conn.run(&command, None, health::MAX_OUTPUT))
        .await
        .map_err(|_| fail(format!("timed out after {}s", TIMEOUT.as_secs())))?
        .map_err(fail)?;
    health::parse(&out.stdout)
        .ok_or_else(|| fail("the server did not answer the health check".into()))
}

/// Reads a host once. Without `connect` it only uses a connection that is
/// open already, and answers `None` when there is none.
#[tauri::command]
pub async fn host_health(
    app: AppHandle,
    host_id: String,
    units: bool,
    connect: bool,
) -> Result<Option<Health>, TestOutcome> {
    let open = live(&app).into_iter().find(|(id, _)| *id == host_id);
    if let Some((_, open)) = open {
        return read(open.connection(), units).await.map(Some);
    }
    if !connect {
        return Ok(None);
    }
    let conn = crate::tunnels::connect(&app, &host_id, (None, false)).await?;
    // Dropped, and so disconnected, as soon as the answer is here.
    read(&conn, units).await.map(Some)
}
