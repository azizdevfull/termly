//! Terminals shared with AI agents. Their text lives in the window (xterm), so
//! reading one is a question to the window and an answer back.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use termly_mcp::{SharedTerminal, Suggested, Suggestion};
use tokio::sync::oneshot;

use crate::hosts::AppState;

const EVENT_SHARED: &str = "terminals://shared";
const EVENT_READ: &str = "terminals://read";
const EVENT_SUGGESTION: &str = "terminals://suggestion";
const EVENT_SUGGESTION_CLOSED: &str = "terminals://suggestion-closed";

const READ_TIMEOUT: Duration = Duration::from_secs(5);
const SUGGESTION_TIMEOUT: Duration = Duration::from_secs(3 * 60);

struct Share {
    pane: String,
    terminal: SharedTerminal,
}

/// By id: the pane it is shown in and who waits for the answer.
type Offers = HashMap<String, (String, oneshot::Sender<Suggested>)>;

#[derive(Default)]
struct Inner {
    opened: u64,
    shares: Vec<Share>,
    reads: HashMap<String, oneshot::Sender<String>>,
    offers: Offers,
}

#[derive(Default)]
pub struct Terminals(Arc<Mutex<Inner>>);

/// Forgets a question once its call ends, however it ends.
struct Asked {
    app: AppHandle,
    inner: Arc<Mutex<Inner>>,
    id: String,
}

impl Drop for Asked {
    fn drop(&mut self) {
        let mut inner = lock(&self.inner);
        inner.reads.remove(&self.id);
        inner.offers.remove(&self.id);
        drop(inner);
        let _ = self.app.emit(EVENT_SUGGESTION_CLOSED, &self.id);
    }
}

fn lock(inner: &Mutex<Inner>) -> MutexGuard<'_, Inner> {
    inner.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadRequest {
    id: String,
    pane: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Offer {
    id: String,
    pane: String,
    agent: String,
    command: String,
    reason: String,
    risk: Option<String>,
}

impl Terminals {
    fn emit(&self, app: &AppHandle) {
        let panes: Vec<String> = lock(&self.0)
            .shares
            .iter()
            .map(|s| s.pane.clone())
            .collect();
        let _ = app.emit(EVENT_SHARED, panes);
    }

    fn pane_of(&self, id: &str) -> Option<String> {
        lock(&self.0)
            .shares
            .iter()
            .find(|s| s.terminal.id == id)
            .map(|s| s.pane.clone())
    }

    fn asked(&self, app: &AppHandle, id: &str) -> Asked {
        Asked {
            app: app.clone(),
            inner: self.0.clone(),
            id: id.to_owned(),
        }
    }

    pub fn shared(&self) -> Vec<SharedTerminal> {
        lock(&self.0)
            .shares
            .iter()
            .map(|s| s.terminal.clone())
            .collect()
    }

    pub async fn read(&self, app: &AppHandle, id: &str) -> Result<String, String> {
        const GONE: &str = "the terminal was closed";
        let pane = self.pane_of(id).ok_or(GONE)?;
        let (tx, rx) = oneshot::channel();
        let request = termly_core::new_host_id();
        lock(&self.0).reads.insert(request.clone(), tx);
        let _asked = self.asked(app, &request);
        let question = ReadRequest { id: request, pane };
        app.emit(EVENT_READ, question)
            .map_err(|_| GONE.to_owned())?;
        tokio::time::timeout(READ_TIMEOUT, rx)
            .await
            .map_err(|_| "the Termly window did not answer".to_owned())?
            .map_err(|_| GONE.to_owned())
    }

    pub async fn suggest(&self, app: &AppHandle, s: Suggestion) -> Suggested {
        let closed = || Suggested::Dismissed("the terminal was closed".into());
        let Some(pane) = self.pane_of(&s.terminal) else {
            return closed();
        };
        let (tx, rx) = oneshot::channel();
        {
            let mut inner = lock(&self.0);
            // One at a time in a terminal: the newest replaces the one before.
            let before = inner
                .offers
                .iter()
                .find(|(_, (p, _))| *p == pane)
                .map(|(id, _)| id.clone());
            if let Some((_, waiting)) = before.and_then(|id| inner.offers.remove(&id)) {
                let _ = waiting.send(Suggested::Dismissed("replaced by a newer one".into()));
            }
            inner.offers.insert(s.id.clone(), (pane.clone(), tx));
        }
        let _asked = self.asked(app, &s.id);
        let offer = Offer {
            id: s.id,
            pane,
            agent: s.agent,
            command: s.command,
            reason: s.reason,
            risk: s.risk,
        };
        if app.emit(EVENT_SUGGESTION, offer).is_err() {
            return closed();
        }
        match tokio::time::timeout(SUGGESTION_TIMEOUT, rx).await {
            Ok(Ok(answer)) => answer,
            Ok(Err(_)) => closed(),
            Err(_) => Suggested::Dismissed("timed out waiting for the user".into()),
        }
    }

    /// Stops sharing one pane.
    fn unshare(&self, app: &AppHandle, pane: &str) {
        {
            let mut inner = lock(&self.0);
            inner.shares.retain(|s| s.pane != pane);
            // Dropping the sender ends the agent's call.
            inner.offers.retain(|_, (p, _)| p != pane);
        }
        self.emit(app);
    }

    /// Stops sharing everything: agent access was turned off.
    pub fn clear(&self, app: &AppHandle) {
        {
            let mut inner = lock(&self.0);
            inner.shares.clear();
            inner.reads.clear();
            inner.offers.clear();
        }
        self.emit(app);
    }
}

/// Lets agents see a pane's terminal, or stops that.
#[tauri::command]
pub async fn terminal_share(
    app: AppHandle,
    state: State<'_, AppState>,
    terminals: State<'_, Terminals>,
    pane: String,
    host_id: String,
    shared: bool,
) -> Result<(), String> {
    if !shared {
        terminals.unshare(&app, &pane);
        return Ok(());
    }
    if !crate::mcp::is_running(&app).await {
        return Err("agent access is off".into());
    }
    state.hosts.get(&host_id).ok_or("host not found")?;
    {
        let mut inner = lock(&terminals.0);
        if inner.shares.iter().all(|s| s.pane != pane) {
            inner.opened += 1;
            let id = format!("t{}", inner.opened);
            inner.shares.push(Share {
                pane,
                terminal: SharedTerminal { id, host_id },
            });
        }
    }
    terminals.emit(&app);
    Ok(())
}

/// A window that starts anew has no terminals open yet.
#[tauri::command]
pub fn terminals_reset(app: AppHandle, terminals: State<'_, Terminals>) {
    terminals.clear(&app);
}

/// The window's answer to a read request.
#[tauri::command]
pub fn terminal_text(terminals: State<'_, Terminals>, id: String, text: String) {
    if let Some(waiting) = lock(&terminals.0).reads.remove(&id) {
        let _ = waiting.send(text);
    }
}

/// The user took a suggestion or dismissed it.
#[tauri::command]
pub fn terminal_suggestion_answer(terminals: State<'_, Terminals>, id: String, inserted: bool) {
    if let Some((_, waiting)) = lock(&terminals.0).offers.remove(&id) {
        let _ = waiting.send(if inserted {
            Suggested::Inserted
        } else {
            Suggested::Dismissed("dismissed by the user".into())
        });
    }
}

pub fn of(app: &AppHandle) -> State<'_, Terminals> {
    app.state::<Terminals>()
}
