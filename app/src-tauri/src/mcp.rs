//! Agent gateway inside the app: SSH for tool calls, the approval prompt,
//! the activity feed, the audit log and the on/off and kill switches.

use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State, UserAttentionType};
use termly_core::Forward;
use termly_core::ssh::{self, Connection, ExecOutput, TestOutcome};
use termly_mcp::bridge::MAX_AGENTS;
use termly_mcp::http::Running;
use termly_mcp::policy::{MAX_RULES, RuleAction, RuleScope};
use termly_mcp::{
    Activity, AgentToken, Approval, ApprovalRequest, Backend, Backups, Caller, Gateway, Grant,
    HostInfo, McpConfig, OpenTunnel, SharedTerminal, Status, Suggested, Suggestion, TunnelSpec,
    Undo, UndoPreview, UserRule,
};
use tokio::sync::oneshot;

use crate::hosts::{AppState, connect_request};
use crate::terminals;
use crate::tunnels::{self, OpenError};

const APPROVAL_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const IDLE_CONNECTION: Duration = Duration::from_secs(5 * 60);
const AUDIT_ROTATE_BYTES: u64 = 10 * 1024 * 1024;

pub const EVENT_ACTIVITY: &str = "mcp://activity";
pub const EVENT_APPROVAL: &str = "mcp://approval";
pub const EVENT_APPROVAL_CLOSED: &str = "mcp://approval-closed";
pub const EVENT_STATUS: &str = "mcp://status";

/// An approval the user has not answered yet.
struct Waiting {
    agent_id: String,
    host_id: String,
    command: String,
    rememberable: bool,
    answer: oneshot::Sender<Approval>,
}

/// By approval id.
type Pending = Arc<Mutex<HashMap<String, Waiting>>>;

pub struct AppBackend {
    app: AppHandle,
    pool: Mutex<HashMap<String, (Arc<Connection>, Instant)>>,
    pending: Pending,
    audit: Mutex<PathBuf>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn describe(alias: &str, outcome: TestOutcome) -> String {
    match outcome {
        TestOutcome::UnknownHostKey { .. } => format!(
            "the host key of {alias} is not trusted yet; ask the user to open a terminal to it in Termly once and accept the fingerprint"
        ),
        TestOutcome::HostKeyChanged { .. } => format!(
            "the host key of {alias} CHANGED since it was trusted; Termly refuses to connect until the user checks it"
        ),
        TestOutcome::AuthFailed { tried } => {
            format!(
                "authentication to {alias} failed (tried {})",
                tried.join(", ")
            )
        }
        TestOutcome::Error { message } => format!("could not connect to {alias}: {message}"),
        TestOutcome::Ok { .. } => "unexpected connection state".into(),
    }
}

/// Removes a pending approval when its call ends, however it ends.
struct PendingGuard {
    id: String,
    pending: Pending,
    app: AppHandle,
}

impl Drop for PendingGuard {
    fn drop(&mut self) {
        lock(&self.pending).remove(&self.id);
        let _ = self.app.emit(EVENT_APPROVAL_CLOSED, &self.id);
    }
}

/// Hides a password that a server echoed back, however unlikely.
fn scrub(out: &mut ExecOutput, secret: &str) {
    if secret.len() >= 4 {
        for text in [&mut out.stdout, &mut out.stderr] {
            if text.contains(secret) {
                *text = text.replace(secret, "********");
            }
        }
    }
}

impl AppBackend {
    async fn connection(&self, host_id: &str) -> Result<Arc<Connection>, String> {
        {
            let mut pool = lock(&self.pool);
            if let Some((conn, used)) = pool.get_mut(host_id)
                && !conn.is_closed()
            {
                *used = Instant::now();
                return Ok(conn.clone());
            }
            pool.remove(host_id);
        }
        let (req, alias) = {
            let state = self.app.state::<AppState>();
            let host = state.hosts.get(host_id).ok_or("the host was removed")?;
            let req = connect_request(
                &state,
                Some(&host.id),
                (&host.address, host.port, &host.user),
                host.auth.clone(),
                (None, None),
                (None, false),
                host.jump.as_deref(),
            )?;
            (req, host.alias)
        };
        let conn = Arc::new(
            ssh::connect(req, true)
                .await
                .map_err(|o| describe(&alias, o))?,
        );
        lock(&self.pool).insert(host_id.to_owned(), (conn.clone(), Instant::now()));
        Ok(conn)
    }

    /// Open connections by host. Looking does not count as using them, so
    /// they still close when agents stop working.
    fn live(&self) -> Vec<(String, Arc<Connection>)> {
        lock(&self.pool)
            .iter()
            .filter(|(_, (conn, _))| !conn.is_closed())
            .map(|(id, (conn, _))| (id.clone(), conn.clone()))
            .collect()
    }

    /// Drops connections nobody used for a while.
    fn prune(&self) {
        lock(&self.pool)
            .retain(|_, (conn, used)| !conn.is_closed() && used.elapsed() < IDLE_CONNECTION);
    }

    fn close_all(&self) {
        lock(&self.pool).clear();
    }

    fn append_audit(&self, entry: &Activity) {
        let path = lock(&self.audit).clone();
        if fs::metadata(&path).is_ok_and(|m| m.len() > AUDIT_ROTATE_BYTES) {
            let _ = fs::rename(&path, path.with_extension("1.jsonl"));
        }
        let Ok(line) = serde_json::to_string(entry) else {
            return;
        };
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
            let _ = writeln!(file, "{line}");
        }
    }

    fn deny_all_pending(&self, why: &str) {
        let senders: Vec<_> = lock(&self.pending).drain().collect();
        for (id, waiting) in senders {
            let _ = waiting.answer.send(Approval::Denied(why.into()));
            let _ = self.app.emit(EVENT_APPROVAL_CLOSED, &id);
        }
    }

    fn deny_pending_of(&self, agent_id: &str, why: &str) {
        let senders: Vec<_> = {
            let mut pending = lock(&self.pending);
            let ids: Vec<String> = pending
                .iter()
                .filter(|(_, w)| w.agent_id == agent_id)
                .map(|(id, _)| id.clone())
                .collect();
            ids.into_iter()
                .filter_map(|id| pending.remove(&id).map(|w| (id, w.answer)))
                .collect()
        };
        for (id, tx) in senders {
            let _ = tx.send(Approval::Denied(why.into()));
            let _ = self.app.emit(EVENT_APPROVAL_CLOSED, &id);
        }
    }

    /// Asks for an approval with a system notification while the window is in the tray.
    fn notify_approval(&self, request: &ApprovalRequest) -> bool {
        const MAX: usize = 120;
        let mut command: String = request.command.chars().take(MAX).collect();
        if request.command.chars().nth(MAX).is_some() {
            command.push('…');
        }
        let root = if request.as_root {
            crate::i18n::tr(" as root", " (root sifatida)")
        } else {
            ""
        };
        crate::background::notify(
            &self.app,
            &crate::i18n::trf!(
                "{} needs your approval",
                "{} tasdigʻingizni kutmoqda",
                request.agent
            ),
            &crate::i18n::trf!(
                "{} on {}{root}: {command}\nOpen Termly from the tray to answer.",
                "{} · {}{root}: {command}\nJavob berish uchun Termlyʼni treydan oching.",
                request.tool,
                request.host_alias
            ),
        )
    }

    fn bring_to_front(&self) {
        if let Some(w) = self.app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            let _ = w.request_user_attention(Some(UserAttentionType::Critical));
        }
    }
}

impl Backend for AppBackend {
    fn hosts(&self) -> Vec<HostInfo> {
        self.app
            .state::<AppState>()
            .hosts
            .list()
            .into_iter()
            .map(|h| HostInfo {
                is_root: h.user == "root",
                sudo: h.sudo,
                id: h.id,
                alias: h.alias,
                tags: h.tags,
                folder: h.folder,
                permission: h.permission,
            })
            .collect()
    }

    async fn exec(
        &self,
        host_id: &str,
        command: String,
        stdin: Option<Vec<u8>>,
        sudo_password: bool,
        max_output: usize,
    ) -> Result<ExecOutput, String> {
        // `tools::root_command` reads the password from the first line.
        let password = if sudo_password {
            let state = self.app.state::<AppState>();
            Some(
                crate::hosts::sudo_password(&state, host_id)?
                    .ok_or("no sudo password is set for this host")?,
            )
        } else {
            None
        };
        let stdin = match &password {
            Some(pw) => {
                let mut data =
                    Vec::with_capacity(pw.len() + 1 + stdin.as_ref().map_or(0, Vec::len));
                data.extend_from_slice(pw.as_bytes());
                data.push(b'\n');
                data.extend_from_slice(stdin.as_deref().unwrap_or_default());
                Some(data)
            }
            None => stdin,
        };
        let conn = self.connection(host_id).await?;
        let result = match conn.run(&command, stdin.as_deref(), max_output).await {
            // A pooled connection may have died since its last use: retry once.
            Err(_) if conn.is_closed() => {
                lock(&self.pool).remove(host_id);
                let conn = self.connection(host_id).await?;
                conn.run(&command, stdin.as_deref(), max_output).await
            }
            other => other,
        };
        result.map(|mut out| {
            if let Some(pw) = &password {
                scrub(&mut out, pw);
            }
            out
        })
    }

    async fn approve(&self, request: ApprovalRequest) -> Approval {
        let (tx, rx) = oneshot::channel();
        let id = request.id.clone();
        let waiting = Waiting {
            agent_id: request.agent_id.clone(),
            host_id: request.host_id.clone(),
            command: request.command.clone(),
            rememberable: request.rememberable,
            answer: tx,
        };
        lock(&self.pending).insert(id.clone(), waiting);
        let _guard = PendingGuard {
            id,
            pending: self.pending.clone(),
            app: self.app.clone(),
        };
        let _ = self.app.emit(EVENT_APPROVAL, &request);
        if !crate::background::in_background(&self.app) || !self.notify_approval(&request) {
            self.bring_to_front();
        }
        let telegram = self.app.try_state::<crate::telegram::Telegram>();
        if let Some(telegram) = &telegram {
            telegram.ask(&request).await;
        }
        let answer = match tokio::time::timeout(APPROVAL_TIMEOUT, rx).await {
            Ok(Ok(answer)) => answer,
            Ok(Err(_)) => Approval::Denied("cancelled".into()),
            Err(_) => Approval::Denied("timed out waiting for the user".into()),
        };
        if let Some(telegram) = &telegram {
            telegram.finish(&request.id, &answer).await;
        }
        answer
    }

    async fn open_tunnel(
        &self,
        caller: &Caller,
        host_id: &str,
        spec: TunnelSpec,
    ) -> Result<String, String> {
        let id = termly_core::new_host_id();
        let forward = Forward {
            id: id.clone(),
            name: String::new(),
            local_port: spec.local_port,
            target: Some(spec.target),
        };
        let expires = tunnels::now_ms() + spec.minutes * 60_000;
        let alias = {
            let state = self.app.state::<AppState>();
            state
                .hosts
                .get(host_id)
                .ok_or("the host was removed")?
                .alias
        };
        let agent = Some((caller.clone(), expires));
        tunnels::open(&self.app, host_id, forward, agent, (None, false))
            .await
            .map_err(|e| match e {
                OpenError::PortBusy { port, free, .. } => {
                    let hint = free.map_or_else(String::new, |f| format!("; {f} is free"));
                    format!("port {port} is not available on the user's computer{hint}")
                }
                OpenError::Connect(outcome) => describe(&alias, outcome),
            })?;
        Ok(id)
    }

    fn download_dir(&self) -> Result<PathBuf, String> {
        self.app
            .path()
            .download_dir()
            .map_err(|e| format!("could not find the Downloads folder: {e}"))
    }

    fn tunnels(&self, agent_id: &str) -> Vec<OpenTunnel> {
        let state = self.app.state::<AppState>();
        tunnels::of_agent(&self.app, agent_id)
            .into_iter()
            .filter_map(|t| {
                Some(OpenTunnel {
                    id: t.forward.id,
                    host_alias: state.hosts.get(&t.host_id)?.alias,
                    spec: TunnelSpec {
                        local_port: t.forward.local_port,
                        target: t.forward.target?,
                        minutes: tunnels::minutes_left(t.expires),
                    },
                    error: t.error,
                })
            })
            .collect()
    }

    fn close_tunnel(&self, agent_id: &str, id: &str) -> bool {
        tunnels::close_own(&self.app, agent_id, id)
    }

    fn terminals(&self) -> Vec<SharedTerminal> {
        terminals::of(&self.app).shared()
    }

    async fn read_terminal(&self, id: &str) -> Result<String, String> {
        terminals::of(&self.app).read(&self.app, id).await
    }

    async fn suggest(&self, suggestion: Suggestion) -> Suggested {
        terminals::of(&self.app)
            .suggest(&self.app, suggestion)
            .await
    }

    fn activity(&self, entry: &Activity) {
        let _ = self.app.emit(EVENT_ACTIVITY, entry);
        if matches!(entry.status, Status::Done | Status::Failed | Status::Denied) {
            self.append_audit(entry);
            crate::telegram::on_activity(&self.app, entry);
        }
    }
}

pub struct McpState {
    gateway: Arc<Gateway<AppBackend>>,
    config: Mutex<McpConfig>,
    config_path: PathBuf,
    agents: Arc<RwLock<Vec<AgentToken>>>,
    running: tokio::sync::Mutex<Option<Running>>,
    error: Mutex<Option<String>>,
    /// Something the user should know, e.g. the port changed.
    notice: Mutex<Option<String>>,
}

impl McpState {
    pub fn new(app: &AppHandle, data: &std::path::Path) -> std::io::Result<Self> {
        let config_path = data.join("mcp.json");
        let config = McpConfig::load_or_create(&config_path)?;
        let backend = AppBackend {
            app: app.clone(),
            pool: Mutex::default(),
            pending: Arc::default(),
            audit: Mutex::new(data.join("audit.jsonl")),
        };
        let gateway = Gateway::new(backend);
        gateway.set_rules(config.rules.clone());
        Ok(Self {
            gateway: Arc::new(gateway),
            agents: Arc::new(RwLock::new(config.agents.clone())),
            config: Mutex::new(config),
            config_path,
            running: tokio::sync::Mutex::default(),
            error: Mutex::default(),
            notice: Mutex::default(),
        })
    }

    /// Connections agents have open now, with their hosts.
    pub fn live_connections(&self) -> Vec<(String, Arc<Connection>)> {
        self.gateway.backend().live()
    }

    fn save(&self, config: &McpConfig) -> Result<(), String> {
        config
            .save(&self.config_path)
            .map_err(|e| format!("could not save agent settings: {e}"))
    }

    /// Changes the settings, saves them, and hands tokens and rules to the server.
    fn update(&self, f: impl FnOnce(&mut McpConfig) -> Result<(), String>) -> Result<(), String> {
        let config = {
            let mut current = lock(&self.config);
            let mut next = current.clone();
            f(&mut next)?;
            self.save(&next)?;
            *current = next.clone();
            next
        };
        *self.agents.write().unwrap_or_else(|e| e.into_inner()) = config.agents;
        self.gateway.set_rules(config.rules);
        Ok(())
    }

    /// Ends what an agent is doing now: running calls and waiting approvals.
    fn stop_agent(&self, agent_id: &str, why: &str) {
        self.gateway.kill_agent(agent_id);
        self.gateway.backend().deny_pending_of(agent_id, why);
        tunnels::close_agents(&self.gateway.backend().app, Some(agent_id));
    }

    async fn start(&self) {
        let mut running = self.running.lock().await;
        if running.is_some() {
            return;
        }
        let port = lock(&self.config).port;
        let serve = |port| termly_mcp::http::serve(self.gateway.clone(), port, self.agents.clone());

        // A copy that is just exiting (e.g. after an update) may still hold
        // the port for a moment.
        let mut result = serve(port).await;
        for _ in 0..10 {
            match &result {
                Err(e) if e.kind() == io::ErrorKind::AddrInUse => {
                    tokio::time::sleep(Duration::from_millis(300)).await;
                    result = serve(port).await;
                }
                _ => break,
            }
        }

        let busy = matches!(&result, Err(e) if e.kind() == io::ErrorKind::AddrInUse);
        if busy
            && tokio::task::spawn_blocking(move || termly_mcp::bridge::is_termly(port))
                .await
                .unwrap_or(false)
        {
            *lock(&self.error) = Some(format!(
                "another Termly is already serving agents on port {port}; close it and turn access on again"
            ));
            return;
        }
        let mut notice = None;
        if busy {
            // Another program owns the port: take a free one and remember it.
            result = serve(0).await;
            if let Ok(r) = &result {
                let new_port = r.addr.port();
                let config = {
                    let mut c = lock(&self.config);
                    c.port = new_port;
                    c.clone()
                };
                if let Err(e) = self.save(&config) {
                    notice = Some(e);
                } else {
                    notice = Some(format!(
                        "Port {port} is used by another program, so Termly now uses {new_port}. \
                         Copy the setup into your agents again."
                    ));
                }
            }
        }
        match result {
            Ok(r) => {
                *running = Some(r);
                *lock(&self.error) = None;
                *lock(&self.notice) = notice;
            }
            Err(e) => {
                *lock(&self.error) = Some(format!("could not listen on 127.0.0.1:{port}: {e}"));
            }
        }
    }

    async fn stop(&self) {
        if let Some(r) = self.running.lock().await.take() {
            r.stop();
        }
        self.gateway.kill_all();
        self.gateway
            .backend()
            .deny_all_pending("agent access was turned off");
        self.gateway.backend().close_all();
        tunnels::close_agents(&self.gateway.backend().app, None);
        terminals::of(&self.gateway.backend().app).clear(&self.gateway.backend().app);
    }

    /// Starts the server if it was on last time, and prunes idle SSH connections.
    pub fn spawn_background(app: AppHandle) {
        tauri::async_runtime::spawn(async move {
            let state = app.state::<McpState>();
            if lock(&state.config).enabled {
                state.start().await;
                let _ = app.emit(EVENT_STATUS, ());
            }
            loop {
                tokio::time::sleep(Duration::from_secs(60)).await;
                state.gateway.backend().prune();
                tunnels::close_expired(&app);
            }
        });
    }

    async fn status(&self) -> McpStatus {
        let config = lock(&self.config).clone();
        let running = self.running.lock().await.as_ref().map(|r| r.addr.port());
        McpStatus {
            enabled: config.enabled,
            running: running.is_some(),
            url: format!("http://127.0.0.1:{}/mcp", running.unwrap_or(config.port)),
            agents: config.agents,
            rules: config.rules,
            grants: self.gateway.grants(),
            error: lock(&self.error).clone(),
            notice: lock(&self.notice).clone(),
            exe_path: std::env::current_exe()
                .map(|p| p.display().to_string())
                .unwrap_or_default(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    enabled: bool,
    running: bool,
    url: String,
    agents: Vec<AgentToken>,
    rules: Vec<UserRule>,
    /// "Allow for 1 hour" answers that still hold.
    grants: Vec<Grant>,
    error: Option<String>,
    notice: Option<String>,
    /// For the Claude Desktop stdio bridge: `<exe> mcp`.
    exe_path: String,
}

#[tauri::command]
pub async fn mcp_status(state: State<'_, McpState>) -> Result<McpStatus, String> {
    Ok(state.status().await)
}

#[tauri::command]
pub async fn mcp_set_enabled(
    app: AppHandle,
    state: State<'_, McpState>,
    enabled: bool,
) -> Result<McpStatus, String> {
    state.update(|c| {
        c.enabled = enabled;
        Ok(())
    })?;
    if enabled {
        state.start().await;
    } else {
        state.stop().await;
    }
    let _ = app.emit(EVENT_STATUS, ());
    Ok(state.status().await)
}

/// The kill switch: turns agent access off and cancels everything in flight.
#[tauri::command]
pub async fn mcp_kill(app: AppHandle, state: State<'_, McpState>) -> Result<McpStatus, String> {
    mcp_set_enabled(app, state, false).await
}

fn find_agent<'a>(c: &'a mut McpConfig, id: &str) -> Result<&'a mut AgentToken, String> {
    c.agents
        .iter_mut()
        .find(|a| a.id == id)
        .ok_or_else(|| "this agent no longer exists".to_owned())
}

async fn changed(app: &AppHandle, state: &McpState) -> McpStatus {
    let _ = app.emit(EVENT_STATUS, ());
    state.status().await
}

/// Adds an agent with its own token.
#[tauri::command]
pub async fn mcp_agent_add(
    app: AppHandle,
    state: State<'_, McpState>,
    name: String,
) -> Result<McpStatus, String> {
    let name = AgentToken::clean_name(&name).ok_or("give the agent a name")?;
    state.update(|c| {
        if c.agents.len() >= MAX_AGENTS {
            return Err(format!("at most {MAX_AGENTS} agents"));
        }
        let id = uuid::Uuid::new_v4().simple().to_string()[..12].to_owned();
        c.agents.push(AgentToken::new(id, &name));
        Ok(())
    })?;
    Ok(changed(&app, &state).await)
}

/// Renames an agent or turns it on or off. Turning it off ends what it is doing.
#[tauri::command]
pub async fn mcp_agent_update(
    app: AppHandle,
    state: State<'_, McpState>,
    id: String,
    name: Option<String>,
    enabled: Option<bool>,
) -> Result<McpStatus, String> {
    let name = match name {
        Some(n) => Some(AgentToken::clean_name(&n).ok_or("give the agent a name")?),
        None => None,
    };
    state.update(|c| {
        let agent = find_agent(c, &id)?;
        if let Some(n) = name {
            agent.name = n;
        }
        if let Some(e) = enabled {
            agent.enabled = e;
        }
        Ok(())
    })?;
    if enabled == Some(false) {
        state.stop_agent(&id, "this agent was turned off");
    }
    Ok(changed(&app, &state).await)
}

/// Issues a new token for one agent; its old setup stops working.
#[tauri::command]
pub async fn mcp_agent_rotate(
    app: AppHandle,
    state: State<'_, McpState>,
    id: String,
) -> Result<McpStatus, String> {
    state.update(|c| {
        find_agent(c, &id)?.token = McpConfig::new_token();
        Ok(())
    })?;
    state.stop_agent(&id, "this agent's token was replaced");
    Ok(changed(&app, &state).await)
}

#[tauri::command]
pub async fn mcp_agent_remove(
    app: AppHandle,
    state: State<'_, McpState>,
    id: String,
) -> Result<McpStatus, String> {
    state.update(|c| {
        find_agent(c, &id)?;
        c.agents.retain(|a| a.id != id);
        Ok(())
    })?;
    state.stop_agent(&id, "this agent was removed");
    Ok(changed(&app, &state).await)
}

/// Replaces the user's rules after checking each one.
#[tauri::command]
pub async fn mcp_rules_set(
    app: AppHandle,
    state: State<'_, McpState>,
    rules: Vec<UserRule>,
) -> Result<McpStatus, String> {
    if rules.len() > MAX_RULES {
        return Err(format!("at most {MAX_RULES} rules"));
    }
    let mut rules = rules;
    for rule in &mut rules {
        rule.pattern = rule.pattern.trim().to_owned();
        rule.validate()?;
        if rule.id.trim().is_empty() {
            rule.id = uuid::Uuid::new_v4().simple().to_string();
        }
    }
    state.update(|c| {
        c.rules = rules;
        Ok(())
    })?;
    Ok(changed(&app, &state).await)
}

#[tauri::command]
pub async fn mcp_grant_revoke(
    app: AppHandle,
    state: State<'_, McpState>,
    id: String,
) -> Result<McpStatus, String> {
    state.gateway.revoke_grant(&id);
    Ok(changed(&app, &state).await)
}

/// Whether an approval also answers for the same command later.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Remember {
    Hour,
    Always,
}

/// Stores what "Allow for 1 hour" or "Always allow" means for a waiting request.
fn remember(state: &McpState, id: &str, how: Remember) -> Result<(), String> {
    let (agent_id, host_id, command) = {
        let pending = lock(&state.gateway.backend().pending);
        let w = pending.get(id).ok_or("this request is no longer waiting")?;
        if !w.rememberable {
            return Err("this action needs your approval every time".into());
        }
        (w.agent_id.clone(), w.host_id.clone(), w.command.clone())
    };
    if how == Remember::Hour {
        state.gateway.grant(&agent_id, &host_id, &command);
        return Ok(());
    }
    let rule = UserRule {
        id: uuid::Uuid::new_v4().simple().to_string(),
        scope: RuleScope::Host { id: host_id },
        pattern: command.trim().to_owned(),
        action: RuleAction::Allow,
        exact: true,
    };
    rule.validate()?;
    state.update(|c| {
        if c.rules.len() >= MAX_RULES {
            return Err(format!("at most {MAX_RULES} rules"));
        }
        c.rules.push(rule);
        Ok(())
    })
}

#[tauri::command]
pub fn mcp_approval_respond(
    app: AppHandle,
    state: State<'_, McpState>,
    id: String,
    approved: bool,
    command: Option<String>,
    remember: Option<Remember>,
) -> Result<(), String> {
    // An edited command is not the one the agent will send again.
    if let Some(how) = remember.filter(|_| approved && command.is_none()) {
        self::remember(&state, &id, how)?;
        let _ = app.emit(EVENT_STATUS, ());
    }
    let answer = if approved {
        Approval::Approved {
            command: command.filter(|c| !c.trim().is_empty()),
        }
    } else {
        Approval::Denied("denied by the user".into())
    };
    answer_approval(&state, &id, answer)
}

/// Answers a waiting approval from outside the app window (Telegram).
pub fn respond(app: &AppHandle, id: &str, answer: Approval) -> Result<(), String> {
    answer_approval(&app.state::<McpState>(), id, answer)
}

fn answer_approval(state: &McpState, id: &str, answer: Approval) -> Result<(), String> {
    let waiting = lock(&state.gateway.backend().pending)
        .remove(id)
        .ok_or("this request is no longer waiting")?;
    waiting
        .answer
        .send(answer)
        .map_err(|_| "this request is no longer waiting".to_owned())
}

fn read_audit(state: &McpState, limit: usize) -> Vec<Value> {
    let path = lock(&state.gateway.backend().audit).clone();
    let text = fs::read_to_string(path).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(limit.min(2000))..]
        .iter()
        .filter_map(|l| serde_json::from_str(l).ok())
        .collect()
}

/// The host and the undo information of an activity entry. Read from the audit
/// log, so the window can only name an entry, not a file.
fn undo_entry(state: &McpState, id: &str) -> Result<(String, Undo), String> {
    let entry = read_audit(state, 2000)
        .into_iter()
        .rev()
        .find(|e| e["id"] == id)
        .ok_or("this entry is no longer in the history")?;
    let host = entry["hostId"].as_str().map(str::to_owned);
    let undo = serde_json::from_value(entry["undo"].clone()).ok();
    host.zip(undo)
        .ok_or_else(|| "this change cannot be undone".to_owned())
}

/// The file now and before an agent's change, for the user to compare.
#[tauri::command]
pub async fn mcp_undo_preview(
    state: State<'_, McpState>,
    id: String,
) -> Result<UndoPreview, String> {
    let (host, undo) = undo_entry(&state, &id)?;
    state.gateway.undo_preview(&host, &undo).await
}

/// Takes an agent's change back. `expected` is the hash of the file the
/// user was shown, `None` when there was no file.
#[tauri::command]
pub async fn mcp_undo(
    state: State<'_, McpState>,
    id: String,
    expected: Option<String>,
) -> Result<(), String> {
    let (host, undo) = undo_entry(&state, &id)?;
    state.gateway.undo(&host, &undo, expected.as_deref()).await
}

/// The `.termly-bak` copies on a host.
#[tauri::command]
pub async fn backups_list(state: State<'_, McpState>, host_id: String) -> Result<Backups, String> {
    state.gateway.backups(&host_id).await
}

#[tauri::command]
pub async fn backups_delete(
    state: State<'_, McpState>,
    host_id: String,
    paths: Vec<String>,
    as_root: bool,
) -> Result<(), String> {
    state
        .gateway
        .delete_backups(&host_id, &paths, as_root)
        .await
}

/// Newest audit entries, oldest first.
#[tauri::command]
pub fn mcp_activity(state: State<'_, McpState>, limit: usize) -> Vec<Value> {
    read_audit(&state, limit)
}

/// Newest audit entries, oldest first, for the Telegram bot.
pub fn audit(app: &AppHandle, limit: usize) -> Vec<Value> {
    read_audit(&app.state::<McpState>(), limit)
}

/// Newest audit entries, oldest first, for the replay. Output was cleaned when
/// it was logged; here secrets in the commands themselves are hidden, too.
#[tauri::command]
pub async fn replay_entries(state: State<'_, McpState>) -> Result<Vec<Value>, String> {
    let mut entries = read_audit(&state, 2000);
    for entry in &mut entries {
        for key in ["detail", "reason", "error"] {
            if let Some(text) = entry[key].as_str() {
                entry[key] = termly_mcp::redact::redact(text).0.into();
            }
        }
    }
    Ok(entries)
}

/// Saves a replay as a web page in the Downloads folder; returns its path.
#[tauri::command]
pub async fn replay_save(app: AppHandle, name: String, html: String) -> Result<String, String> {
    use termly_mcp::download::{free_path, local_name, save};
    let dir = app
        .path()
        .download_dir()
        .map_err(|e| format!("could not find the Downloads folder: {e}"))?;
    let path = free_path(&dir, &format!("{}.html", local_name(&name)))?;
    save(&path, html.as_bytes())?;
    Ok(path.display().to_string())
}

/// Whether agents can connect now.
pub async fn is_running(app: &AppHandle) -> bool {
    app.state::<McpState>().running.lock().await.is_some()
}

/// What the Telegram bot's /status shows.
pub struct Overview {
    pub enabled: bool,
    pub running: bool,
    /// Name and whether it is on.
    pub agents: Vec<(String, bool)>,
    pub waiting: usize,
    pub error: Option<String>,
}

pub async fn overview(app: &AppHandle) -> Overview {
    let state = app.state::<McpState>();
    let status = state.status().await;
    Overview {
        enabled: status.enabled,
        running: status.running,
        agents: status
            .agents
            .into_iter()
            .map(|a| (a.name, a.enabled))
            .collect(),
        waiting: lock(&state.gateway.backend().pending).len(),
        error: status.error,
    }
}

/// The kill switch, pressed from outside the app window (Telegram).
pub async fn turn_off(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<McpState>();
    state.update(|c| {
        c.enabled = false;
        Ok(())
    })?;
    state.stop().await;
    let _ = app.emit(EVENT_STATUS, ());
    Ok(())
}

/// `Termly mcp [--agent <id>]`: stdio bridge for clients such as Claude Desktop.
pub fn run_bridge() -> i32 {
    let Some(path) = termly_mcp::bridge::default_config_path("dev.termly.desktop") else {
        eprintln!("termly mcp: could not find the app data folder");
        return 1;
    };
    let args: Vec<String> = std::env::args().skip(2).collect();
    let agent = args
        .iter()
        .position(|a| a == "--agent")
        .and_then(|i| args.get(i + 1))
        .map(String::as_str);
    match termly_mcp::bridge::run_stdio(&path, agent) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("termly mcp: {e}");
            1
        }
    }
}
