//! Streamable HTTP transport on 127.0.0.1, guarded by a bearer token.

use std::collections::HashMap;
use std::io;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex, RwLock};

use axum::Router;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use serde_json::Value;
use tokio::sync::oneshot;

use crate::bridge::AgentToken;
use crate::gateway::{Backend, Caller, Gateway};
use crate::protocol;

pub const SESSION_HEADER: &str = "mcp-session-id";
/// Body of `GET /health`, so Termly can tell its own gateway from other programs.
pub const HEALTH_BODY: &str = "termly-mcp";

struct Shared<B> {
    gateway: Arc<Gateway<B>>,
    agents: Arc<RwLock<Vec<AgentToken>>>,
    /// Session id → agent id.
    sessions: Mutex<HashMap<String, String>>,
}

/// A running server; dropping it does not stop it, `stop` does.
pub struct Running {
    pub addr: SocketAddr,
    shutdown: oneshot::Sender<()>,
}

impl Running {
    pub fn stop(self) {
        let _ = self.shutdown.send(());
    }
}

/// Compares without leaking the position of the first difference.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

enum Auth {
    Agent(Caller),
    /// A known token whose agent the user turned off.
    Off,
    Rejected,
}

fn authorize(headers: &HeaderMap, agents: &RwLock<Vec<AgentToken>>) -> Auth {
    let Some(given) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
    else {
        return Auth::Rejected;
    };
    let agents = agents.read().unwrap_or_else(|e| e.into_inner());
    // Compare against every token so timing does not reveal which one is close.
    let mut found = None;
    for agent in agents.iter() {
        if !agent.token.is_empty() && same(given.as_bytes(), agent.token.as_bytes()) {
            found = Some(agent);
        }
    }
    match found {
        Some(a) if a.enabled => Auth::Agent(Caller {
            id: a.id.clone(),
            name: a.name.clone(),
        }),
        Some(_) => Auth::Off,
        None => Auth::Rejected,
    }
}

fn rejection(auth: &Auth) -> Option<Response> {
    match auth {
        Auth::Agent(_) => None,
        Auth::Off => {
            Some((StatusCode::FORBIDDEN, "this agent is turned off in Termly").into_response())
        }
        Auth::Rejected => Some(
            (
                StatusCode::UNAUTHORIZED,
                [(header::WWW_AUTHENTICATE, "Bearer")],
                "missing or wrong Termly token",
            )
                .into_response(),
        ),
    }
}

/// Browsers send `Origin`; only local pages may talk to the gateway.
fn origin_ok(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) else {
        return true;
    };
    let host = origin
        .split("://")
        .nth(1)
        .unwrap_or_default()
        .split([':', '/'])
        .next()
        .unwrap_or_default();
    matches!(host, "127.0.0.1" | "localhost" | "[::1]") || origin == "null"
}

async fn post_mcp<B: Backend>(
    State(shared): State<Arc<Shared<B>>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if !origin_ok(&headers) {
        return (StatusCode::FORBIDDEN, "origin not allowed").into_response();
    }
    let auth = authorize(&headers, &shared.agents);
    if let Some(r) = rejection(&auth) {
        return r;
    }
    let Auth::Agent(caller) = auth else {
        unreachable!("rejection handles every other case");
    };
    let Ok(msg) = serde_json::from_slice::<Value>(&body) else {
        return axum::Json(protocol::parse_error()).into_response();
    };

    let reply = protocol::handle(&shared.gateway, &caller, msg).await;
    let new_session = reply.client.map(|_| {
        let id = uuid::Uuid::new_v4().simple().to_string();
        shared
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id.clone(), caller.id.clone());
        id
    });
    let mut response = match reply.body {
        Some(body) => axum::Json(body).into_response(),
        None => StatusCode::ACCEPTED.into_response(),
    };
    if let Some(id) = new_session.and_then(|id| HeaderValue::from_str(&id).ok()) {
        response.headers_mut().insert(SESSION_HEADER, id);
    }
    response
}

async fn delete_session<B: Backend>(
    State(shared): State<Arc<Shared<B>>>,
    headers: HeaderMap,
) -> StatusCode {
    if !matches!(authorize(&headers, &shared.agents), Auth::Agent(_)) {
        return StatusCode::UNAUTHORIZED;
    }
    if let Some(s) = headers.get(SESSION_HEADER).and_then(|v| v.to_str().ok()) {
        shared
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(s);
    }
    StatusCode::OK
}

/// Binds `127.0.0.1:port` (0 picks a free port) and serves `/mcp`.
pub async fn serve<B: Backend>(
    gateway: Arc<Gateway<B>>,
    port: u16,
    agents: Arc<RwLock<Vec<AgentToken>>>,
) -> io::Result<Running> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    let addr = listener.local_addr()?;
    let shared = Arc::new(Shared {
        gateway,
        agents,
        sessions: Mutex::default(),
    });
    let app = Router::new()
        .route(
            "/mcp",
            post(post_mcp::<B>)
                .get(|| async { StatusCode::METHOD_NOT_ALLOWED })
                .delete(delete_session::<B>),
        )
        .route("/health", get(|| async { HEALTH_BODY }))
        .with_state(shared);
    let (shutdown, stopped) = oneshot::channel::<()>();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = stopped.await;
            })
            .await;
    });
    Ok(Running { addr, shutdown })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_rules() {
        let mut h = HeaderMap::new();
        assert!(origin_ok(&h));
        h.insert(
            header::ORIGIN,
            HeaderValue::from_static("http://localhost:3000"),
        );
        assert!(origin_ok(&h));
        h.insert(
            header::ORIGIN,
            HeaderValue::from_static("https://evil.example"),
        );
        assert!(!origin_ok(&h));
        h.insert(
            header::ORIGIN,
            HeaderValue::from_static("http://127.0.0.1.evil.example"),
        );
        assert!(!origin_ok(&h));
    }

    #[test]
    fn token_must_match_exactly() {
        let agents = |token: &str, enabled| {
            let mut a = AgentToken::new("id".into(), "Claude");
            a.token = token.into();
            a.enabled = enabled;
            RwLock::new(vec![a])
        };
        let mut h = HeaderMap::new();
        assert!(matches!(
            authorize(&h, &agents("abc", true)),
            Auth::Rejected
        ));
        h.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer abc"),
        );
        assert!(
            matches!(authorize(&h, &agents("abc", true)), Auth::Agent(c) if c.name == "Claude")
        );
        assert!(matches!(authorize(&h, &agents("abc", false)), Auth::Off));
        assert!(matches!(
            authorize(&h, &agents("abcd", true)),
            Auth::Rejected
        ));
        assert!(matches!(authorize(&h, &agents("", true)), Auth::Rejected));
    }
}
