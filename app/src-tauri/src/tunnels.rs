//! Port forwards that are open now: the user's saved ones and those AI agents
//! opened after the user approved them.

use std::collections::HashMap;
use std::io;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use termly_core::ssh::{self, Connection, TestOutcome};
use termly_core::tunnel::{self, Tunnel};
use termly_core::{Forward, Target};
use termly_mcp::Caller;

use crate::hosts::{AppState, Approval, connect_request};

pub use termly_mcp::gateway::now_ms;

const EVENT_CHANGED: &str = "tunnels://changed";

struct Open {
    host_id: String,
    forward: Forward,
    /// The agent that opened it and when it ends (Unix ms); `None` for the user.
    agent: Option<(Caller, u64)>,
    tunnel: Tunnel,
}

/// Open tunnels by the id of their forward.
#[derive(Default)]
pub struct Tunnels(Mutex<HashMap<String, Open>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelView {
    pub host_id: String,
    #[serde(flatten)]
    pub forward: Forward,
    /// Name of the agent that opened it.
    pub agent: Option<String>,
    /// When Termly closes it, in Unix milliseconds.
    pub expires: Option<u64>,
    pub error: Option<String>,
}

/// Why a tunnel did not open; the UI tells them apart by `status`.
#[derive(Serialize)]
#[serde(untagged)]
pub enum OpenError {
    PortBusy {
        status: &'static str,
        port: u16,
        /// A port that is free now.
        free: Option<u16>,
    },
    Connect(TestOutcome),
}

fn fail(message: impl Into<String>) -> OpenError {
    OpenError::Connect(TestOutcome::Error {
        message: message.into(),
    })
}

impl Tunnels {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Open>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn list(&self) -> Vec<(TunnelView, Option<String>)> {
        self.lock()
            .values()
            .map(|o| {
                let view = TunnelView {
                    host_id: o.host_id.clone(),
                    forward: o.forward.clone(),
                    agent: o.agent.as_ref().map(|(a, _)| a.name.clone()),
                    expires: o.agent.as_ref().map(|(_, at)| *at),
                    error: o.tunnel.error(),
                };
                (view, o.agent.as_ref().map(|(a, _)| a.id.clone()))
            })
            .collect()
    }
}

/// Opens a new connection to a saved host.
pub async fn connect(
    app: &AppHandle,
    host_id: &str,
    approval: Approval,
) -> Result<Connection, TestOutcome> {
    let req = {
        let state = app.state::<AppState>();
        let fail = |message: String| TestOutcome::Error { message };
        let host = state
            .hosts
            .get(host_id)
            .ok_or_else(|| fail("the host was removed".into()))?;
        connect_request(
            &state,
            Some(&host.id),
            (&host.address, host.port, &host.user),
            host.auth.clone(),
            (None, None),
            approval,
            host.jump.as_deref(),
        )
        .map_err(fail)?
    };
    ssh::connect(req, true).await
}

/// Opens the local port first, so a busy one is reported without connecting.
pub async fn open(
    app: &AppHandle,
    host_id: &str,
    forward: Forward,
    agent: Option<(Caller, u64)>,
    approval: Approval,
) -> Result<(), OpenError> {
    let tunnels = app.state::<Tunnels>();
    if tunnels.lock().contains_key(&forward.id) {
        return Ok(());
    }
    let port = forward.local_port;
    let listener = tunnel::listen(port).await.map_err(|e| match e.kind() {
        // Windows reserves port ranges, Unix the ones below 1024.
        io::ErrorKind::AddrInUse | io::ErrorKind::PermissionDenied => OpenError::PortBusy {
            status: "port-busy",
            port,
            free: tunnel::free_port(port),
        },
        _ => fail(format!("could not listen on 127.0.0.1:{port}: {e}")),
    })?;
    let conn = connect(app, host_id, approval)
        .await
        .map_err(OpenError::Connect)?;

    let (reconnect_app, id) = (app.clone(), host_id.to_owned());
    let reconnect: tunnel::Reconnect = Box::new(move || {
        let (app, id) = (reconnect_app.clone(), id.clone());
        Box::pin(async move {
            let alias = app.state::<AppState>().hosts.get(&id).map(|h| h.alias);
            connect(&app, &id, (None, false))
                .await
                .map_err(|o| crate::mcp::describe(&alias.unwrap_or_default(), o))
        })
    });
    let changed_app = app.clone();
    let on_change = Box::new(move || changed(&changed_app));
    let tunnel = Tunnel::start(listener, forward.target.clone(), conn, reconnect, on_change);
    tunnels.lock().insert(
        forward.id.clone(),
        Open {
            host_id: host_id.to_owned(),
            forward,
            agent,
            tunnel,
        },
    );
    changed(app);
    Ok(())
}

fn changed(app: &AppHandle) {
    let _ = app.emit(EVENT_CHANGED, ());
}

fn close_where(app: &AppHandle, which: impl Fn(&str, &Open) -> bool) -> bool {
    // Taken out first: dropping a tunnel must not happen under the lock.
    let closed: Vec<Open> = {
        let tunnels = app.state::<Tunnels>();
        let mut open = tunnels.lock();
        open.extract_if(|id, o| which(id, o))
            .map(|(_, o)| o)
            .collect()
    };
    if !closed.is_empty() {
        changed(app);
    }
    !closed.is_empty()
}

pub fn close_host(app: &AppHandle, host_id: &str) {
    close_where(app, |_, o| o.host_id == host_id);
}

/// Closes what agents opened: all of it, or one agent's.
pub fn close_agents(app: &AppHandle, agent_id: Option<&str>) {
    close_where(app, |_, o| {
        o.agent
            .as_ref()
            .is_some_and(|(a, _)| agent_id.is_none_or(|id| a.id == id))
    });
}

/// Closes one tunnel, only if this agent opened it.
pub fn close_own(app: &AppHandle, agent_id: &str, id: &str) -> bool {
    close_where(app, |key, o| {
        key == id && o.agent.as_ref().is_some_and(|(a, _)| a.id == agent_id)
    })
}

/// Closes agents' tunnels whose time is up. Goes by the clock, so time the
/// computer spent asleep counts too.
pub fn close_expired(app: &AppHandle) {
    let now = now_ms();
    close_where(app, |_, o| {
        o.agent.as_ref().is_some_and(|(_, at)| *at <= now)
    });
}

/// Whole minutes until `expires`, rounded up.
pub fn minutes_left(expires: Option<u64>) -> u64 {
    expires.map_or(0, |at| at.saturating_sub(now_ms()).div_ceil(60_000))
}

pub fn of_agent(app: &AppHandle, agent_id: &str) -> Vec<TunnelView> {
    app.state::<Tunnels>()
        .list()
        .into_iter()
        .filter(|(_, agent)| agent.as_deref() == Some(agent_id))
        .map(|(view, _)| view)
        .collect()
}

#[tauri::command]
pub fn tunnels_list(tunnels: State<'_, Tunnels>) -> Vec<TunnelView> {
    let mut list: Vec<_> = tunnels.list().into_iter().map(|(v, _)| v).collect();
    list.sort_by_key(|t| t.forward.local_port);
    list
}

#[tauri::command]
pub async fn tunnel_open(
    app: AppHandle,
    host_id: String,
    forward_id: String,
    accept_fingerprint: Option<String>,
    replace_key: bool,
) -> Result<(), OpenError> {
    let forward = app
        .state::<AppState>()
        .hosts
        .get(&host_id)
        .and_then(|h| h.forwards.into_iter().find(|f| f.id == forward_id))
        .ok_or_else(|| fail("this port forward no longer exists"))?;
    open(
        &app,
        &host_id,
        forward,
        None,
        (accept_fingerprint, replace_key),
    )
    .await
}

#[tauri::command]
pub fn tunnel_close(app: AppHandle, id: String) {
    close_where(&app, |key, _| key == id);
}

/// Saves a forward; a running one with the same id is closed first, since its
/// port or target may be different now.
#[tauri::command]
pub fn forward_save(
    app: AppHandle,
    state: State<'_, AppState>,
    host_id: String,
    id: Option<String>,
    name: String,
    local_port: u16,
    target: Option<Target>,
) -> Result<String, String> {
    let forward = Forward {
        id: id.unwrap_or_else(termly_core::new_host_id),
        name: name.trim().to_owned(),
        local_port,
        target: target.map(|t| Target {
            host: t.host.trim().to_owned(),
            port: t.port,
        }),
    };
    let id = forward.id.clone();
    state
        .hosts
        .save_forward(&host_id, forward)
        .map_err(|e| e.to_string())?;
    close_where(&app, |key, _| key == id);
    Ok(id)
}

#[tauri::command]
pub fn forward_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    host_id: String,
    id: String,
) -> Result<(), String> {
    state
        .hosts
        .delete_forward(&host_id, &id)
        .map_err(|e| e.to_string())?;
    close_where(&app, |key, _| key == id);
    Ok(())
}
