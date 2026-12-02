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

use crate::gateway::{Backend, Gateway};
use crate::protocol;

pub const SESSION_HEADER: &str = "mcp-session-id";
/// Body of `GET /health`, so Termly can tell its own gateway from other programs.
pub const HEALTH_BODY: &str = "termly-mcp";

struct Shared<B> {
    gateway: Arc<Gateway<B>>,
    token: Arc<RwLock<String>>,
    /// Session id → client name.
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

fn authorized(headers: &HeaderMap, token: &str) -> bool {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .is_some_and(|given| !token.is_empty() && same(given.trim().as_bytes(), token.as_bytes()))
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
    let token = shared
        .token
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if !authorized(&headers, &token) {
        return (
            StatusCode::UNAUTHORIZED,
            [(header::WWW_AUTHENTICATE, "Bearer")],
            "missing or wrong Termly token",
        )
            .into_response();
    }
    let Ok(msg) = serde_json::from_slice::<Value>(&body) else {
        return axum::Json(protocol::parse_error()).into_response();
    };

    let session = headers
        .get(SESSION_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let agent = session
        .as_ref()
        .and_then(|s| {
            shared
                .sessions
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get(s)
                .cloned()
        })
        .unwrap_or_else(|| "agent".to_owned());

    let reply = protocol::handle(&shared.gateway, &agent, msg).await;
    let new_session = reply.client.map(|client| {
        let id = uuid::Uuid::new_v4().simple().to_string();
        shared
            .sessions
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id.clone(), client);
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
    let token = shared
        .token
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    if !authorized(&headers, &token) {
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
    token: Arc<RwLock<String>>,
) -> io::Result<Running> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await?;
    let addr = listener.local_addr()?;
    let shared = Arc::new(Shared {
        gateway,
        token,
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
        let mut h = HeaderMap::new();
        assert!(!authorized(&h, "abc"));
        h.insert(
            header::AUTHORIZATION,
            HeaderValue::from_static("Bearer abc"),
        );
        assert!(authorized(&h, "abc"));
        assert!(!authorized(&h, "abcd"));
        assert!(!authorized(&h, ""));
    }
}
