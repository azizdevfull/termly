//! Stdio ↔ HTTP bridge for clients that only launch stdio servers
//! (Claude Desktop). Run as `Termly mcp`; it forwards each JSON-RPC line to
//! the running app and never touches hosts or secrets itself.

use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::gateway::now_ms;
use crate::http::SESSION_HEADER;
use crate::policy::UserRule;
use crate::protocol;

pub const DEFAULT_PORT: u16 = 47821;
/// Id of the agent created first; the bridge uses it when no `--agent` is given.
pub const DEFAULT_AGENT: &str = "default";
pub const MAX_AGENTS: usize = 50;
pub const MAX_AGENT_NAME: usize = 40;

fn yes() -> bool {
    true
}

/// One agent's access: its own token, name and on/off switch.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentToken {
    pub id: String,
    pub name: String,
    pub token: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    /// Unix time in milliseconds.
    #[serde(default)]
    pub created: u64,
}

impl AgentToken {
    pub fn new(id: String, name: &str) -> Self {
        Self {
            id,
            name: Self::clean_name(name).unwrap_or_else(|| "Agent".into()),
            token: McpConfig::new_token(),
            enabled: true,
            created: now_ms(),
        }
    }

    /// Trimmed, single-line and short; `None` when nothing is left.
    pub fn clean_name(name: &str) -> Option<String> {
        let name: String = name
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .filter(|c| !c.is_control())
            .take(MAX_AGENT_NAME)
            .collect();
        (!name.is_empty()).then_some(name)
    }
}

/// Persisted gateway settings, shared by the app and the bridge.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpConfig {
    pub enabled: bool,
    pub port: u16,
    /// Single shared token of Termly 0.5 and earlier; moved into `agents` on load.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub token: String,
    #[serde(default)]
    pub agents: Vec<AgentToken>,
    #[serde(default)]
    pub rules: Vec<UserRule>,
}

impl McpConfig {
    pub fn new_token() -> String {
        format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        )
    }

    /// Reads `path`, creating a disabled config with one agent if missing.
    /// An old single token becomes the "Default" agent, so existing setups keep working.
    pub fn load_or_create(path: &Path) -> io::Result<Self> {
        let parsed = fs::read_to_string(path)
            .ok()
            .and_then(|t| serde_json::from_str::<Self>(&t).ok());
        let fresh = parsed.is_none();
        let mut config = parsed.unwrap_or(Self {
            enabled: false,
            port: DEFAULT_PORT,
            token: String::new(),
            agents: Vec::new(),
            rules: Vec::new(),
        });
        let mut changed = fresh;
        if !config.token.is_empty() {
            let token = std::mem::take(&mut config.token);
            if !config.agents.iter().any(|a| a.token == token) {
                let mut agent = AgentToken::new(DEFAULT_AGENT.into(), "Default");
                agent.token = token;
                config.agents.insert(0, agent);
            }
            changed = true;
        }
        if fresh {
            config
                .agents
                .push(AgentToken::new(DEFAULT_AGENT.into(), "Default"));
        }
        if changed {
            config.save(path)?;
        }
        Ok(config)
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        fs::rename(tmp, path)
    }
}

/// Where the app keeps `mcp.json`, matching Tauri's app data directory.
pub fn default_config_path(identifier: &str) -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
    };
    base.map(|b| b.join(identifier).join("mcp.json"))
}

const NOT_RUNNING: &str =
    "Termly is not running or agent access is off. Open Termly and turn on agent access.";

struct HttpReply {
    status: u16,
    session: Option<String>,
    body: Vec<u8>,
}

fn post(port: u16, token: &str, session: Option<&str>, body: &[u8]) -> io::Result<HttpReply> {
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port))?;
    let mut head = format!(
        "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\n\
         Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\n\
         Content-Length: {}\r\nConnection: close\r\n",
        body.len()
    );
    if let Some(s) = session {
        head.push_str(&format!("{SESSION_HEADER}: {s}\r\n"));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(body)?;

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw)?;
    let split = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "bad HTTP response"))?;
    let head = String::from_utf8_lossy(&raw[..split]).into_owned();
    let mut body = raw[split + 4..].to_vec();
    let mut lines = head.lines();
    let status = lines
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse().ok())
        .unwrap_or(0);
    let mut session = None;
    let mut chunked = false;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        let (name, value) = (name.trim().to_ascii_lowercase(), value.trim());
        if name == SESSION_HEADER {
            session = Some(value.to_owned());
        } else if name == "transfer-encoding" && value.eq_ignore_ascii_case("chunked") {
            chunked = true;
        }
    }
    if chunked {
        body = dechunk(&body);
    }
    Ok(HttpReply {
        status,
        session,
        body,
    })
}

/// True when a Termly gateway answers on `port` (e.g. another running copy).
pub fn is_termly(port: u16) -> bool {
    let probe = || -> io::Result<bool> {
        let addr = (Ipv4Addr::LOCALHOST, port).into();
        let mut stream = TcpStream::connect_timeout(&addr, std::time::Duration::from_millis(500))?;
        stream.set_read_timeout(Some(std::time::Duration::from_secs(1)))?;
        write!(
            stream,
            "GET /health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        )?;
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw)?;
        Ok(String::from_utf8_lossy(&raw).contains(crate::http::HEALTH_BODY))
    };
    probe().unwrap_or(false)
}

fn dechunk(mut data: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    while let Some(eol) = data.windows(2).position(|w| w == b"\r\n") {
        let size = std::str::from_utf8(&data[..eol])
            .ok()
            .and_then(|s| usize::from_str_radix(s.split(';').next()?.trim(), 16).ok())
            .unwrap_or(0);
        if size == 0 || data.len() < eol + 2 + size {
            break;
        }
        out.extend_from_slice(&data[eol + 2..eol + 2 + size]);
        data = &data[(eol + 4 + size).min(data.len())..];
    }
    out
}

fn reply_error(out: &mut impl Write, msg: &Value, text: &str) -> io::Result<()> {
    if let Some(id) = msg.get("id") {
        let err = protocol::error(id.clone(), -32000, text);
        writeln!(out, "{err}")?;
        out.flush()?;
    }
    Ok(())
}

const AGENT_REMOVED: &str =
    "This agent was removed in Termly. Copy its setup again from Termly → Connect agent.";

/// Forwards stdin lines to the gateway until stdin closes, as `agent`
/// (the agent's id in Termly; the default agent when `None`).
pub fn run_stdio(config_path: &Path, agent: Option<&str>) -> io::Result<()> {
    let agent = agent.unwrap_or(DEFAULT_AGENT);
    let stdin = BufReader::new(io::stdin().lock());
    let mut stdout = io::stdout().lock();
    let mut session: Option<String> = None;
    for line in stdin.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let msg: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => {
                writeln!(stdout, "{}", protocol::parse_error())?;
                stdout.flush()?;
                continue;
            }
        };
        let config = fs::read_to_string(config_path)
            .ok()
            .and_then(|t| serde_json::from_str::<McpConfig>(&t).ok());
        let Some(config) = config.filter(|c| c.enabled) else {
            reply_error(&mut stdout, &msg, NOT_RUNNING)?;
            continue;
        };
        let Some(token) = config
            .agents
            .iter()
            .find(|a| a.id == agent)
            .map(|a| a.token.clone())
        else {
            reply_error(&mut stdout, &msg, AGENT_REMOVED)?;
            continue;
        };
        match post(config.port, &token, session.as_deref(), line.as_bytes()) {
            Ok(reply) => {
                if let Some(s) = reply.session {
                    session = Some(s);
                }
                match reply.status {
                    200 => {
                        stdout.write_all(reply.body.trim_ascii())?;
                        stdout.write_all(b"\n")?;
                        stdout.flush()?;
                    }
                    202 => {}
                    401 => reply_error(
                        &mut stdout,
                        &msg,
                        "Termly rejected the token. Copy the agent setup again from Termly.",
                    )?,
                    403 => reply_error(
                        &mut stdout,
                        &msg,
                        "This agent is turned off in Termly. Turn it on in Termly → Connect agent.",
                    )?,
                    code => {
                        reply_error(&mut stdout, &msg, &format!("Termly returned HTTP {code}"))?
                    }
                }
            }
            Err(_) => reply_error(&mut stdout, &msg, NOT_RUNNING)?,
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gateway::Gateway;
    use crate::gateway::tests::Mock;
    use std::sync::{Arc, RwLock};

    #[test]
    fn config_is_created_once_and_reused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub").join("mcp.json");
        let a = McpConfig::load_or_create(&path).unwrap();
        assert!(!a.enabled);
        assert_eq!(a.agents.len(), 1);
        assert_eq!(a.agents[0].id, DEFAULT_AGENT);
        assert_eq!(a.agents[0].token.len(), 64);
        let b = McpConfig::load_or_create(&path).unwrap();
        assert_eq!(a, b);

        // Removing every agent is kept; none comes back on its own.
        let mut c = b.clone();
        c.agents.clear();
        c.save(&path).unwrap();
        assert!(McpConfig::load_or_create(&path).unwrap().agents.is_empty());
    }

    #[test]
    fn old_single_token_becomes_default_agent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        fs::write(
            &path,
            r#"{"enabled":true,"port":47821,"token":"old-token"}"#,
        )
        .unwrap();
        let c = McpConfig::load_or_create(&path).unwrap();
        assert!(c.enabled && c.token.is_empty());
        assert_eq!(c.agents.len(), 1);
        assert_eq!(c.agents[0].id, DEFAULT_AGENT);
        assert_eq!(c.agents[0].token, "old-token");
        assert!(
            !fs::read_to_string(&path)
                .unwrap()
                .contains("\"token\":\"old")
        );
    }

    #[test]
    fn agent_names_are_cleaned() {
        assert_eq!(
            AgentToken::clean_name("  Claude \n Code "),
            Some("Claude Code".into())
        );
        assert_eq!(AgentToken::clean_name(" \t"), None);
        assert_eq!(
            AgentToken::clean_name(&"x".repeat(99)).unwrap().len(),
            MAX_AGENT_NAME
        );
    }

    #[test]
    fn dechunks_bodies() {
        assert_eq!(dechunk(b"3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n"), b"abcde");
    }

    /// Full path: blocking client → HTTP server → gateway → mock backend.
    #[test]
    fn http_round_trip_with_token_and_session() {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .enable_all()
            .build()
            .unwrap();
        let mut agent = AgentToken::new("a1".into(), "Claude");
        agent.token = "secret".into();
        let mut off = AgentToken::new("a2".into(), "Cursor");
        off.token = "paused".into();
        off.enabled = false;
        let token = Arc::new(RwLock::new(vec![agent, off]));
        let gateway = Arc::new(Gateway::new(Arc::new(Mock::default())));
        let running = rt
            .block_on(crate::http::serve(gateway, 0, token.clone()))
            .unwrap();
        let port = running.addr.port();

        let init = br#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"test-agent"}}}"#;
        let bad = post(port, "wrong", None, init).unwrap();
        assert_eq!(bad.status, 401);
        assert_eq!(post(port, "paused", None, init).unwrap().status, 403);

        let r = post(port, "secret", None, init).unwrap();
        assert_eq!(r.status, 200);
        let session = r.session.expect("session id");
        let body: Value = serde_json::from_slice(&r.body).unwrap();
        assert_eq!(body["result"]["serverInfo"]["name"], "termly");

        let note = br#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#;
        assert_eq!(
            post(port, "secret", Some(&session), note).unwrap().status,
            202
        );

        let call =
            br#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_hosts"}}"#;
        let r = post(port, "secret", Some(&session), call).unwrap();
        let body: Value = serde_json::from_slice(&r.body).unwrap();
        assert!(
            body["result"]["content"][0]["text"]
                .as_str()
                .unwrap()
                .contains("web")
        );

        assert!(is_termly(port));
        let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let other_port = other.local_addr().unwrap().port();
        std::thread::spawn(move || {
            if let Ok((mut s, _)) = other.accept() {
                let _ = s.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nhi");
            }
        });
        assert!(!is_termly(other_port));

        token.write().unwrap()[0].token = "rotated".into();
        assert_eq!(
            post(port, "secret", Some(&session), call).unwrap().status,
            401
        );
        running.stop();
    }
}
