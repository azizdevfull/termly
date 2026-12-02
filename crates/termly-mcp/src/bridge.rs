//! Stdio ↔ HTTP bridge for clients that only launch stdio servers
//! (Claude Desktop). Run as `Termly mcp`; it forwards each JSON-RPC line to
//! the running app and never touches hosts or secrets itself.

use std::fs;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpStream};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::http::SESSION_HEADER;
use crate::protocol;

pub const DEFAULT_PORT: u16 = 47821;

/// Persisted gateway settings, shared by the app and the bridge.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct McpConfig {
    pub enabled: bool,
    pub port: u16,
    pub token: String,
}

impl McpConfig {
    pub fn new_token() -> String {
        format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        )
    }

    /// Reads `path`, creating a disabled config with a fresh token if missing.
    pub fn load_or_create(path: &Path) -> io::Result<Self> {
        if let Ok(text) = fs::read_to_string(path)
            && let Ok(config) = serde_json::from_str::<Self>(&text)
            && !config.token.is_empty()
        {
            return Ok(config);
        }
        let config = Self {
            enabled: false,
            port: DEFAULT_PORT,
            token: Self::new_token(),
        };
        config.save(path)?;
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

/// Forwards stdin lines to the gateway until stdin closes.
pub fn run_stdio(config_path: &Path) -> io::Result<()> {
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
        match post(
            config.port,
            &config.token,
            session.as_deref(),
            line.as_bytes(),
        ) {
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
        assert_eq!(a.token.len(), 64);
        let b = McpConfig::load_or_create(&path).unwrap();
        assert_eq!(a, b);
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
        let token = Arc::new(RwLock::new("secret".to_owned()));
        let gateway = Arc::new(Gateway::new(Arc::new(Mock::default())));
        let running = rt
            .block_on(crate::http::serve(gateway, 0, token.clone()))
            .unwrap();
        let port = running.addr.port();

        let init = br#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"test-agent"}}}"#;
        let bad = post(port, "wrong", None, init).unwrap();
        assert_eq!(bad.status, 401);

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

        *token.write().unwrap() = "rotated".into();
        assert_eq!(
            post(port, "secret", Some(&session), call).unwrap().status,
            401
        );
        running.stop();
    }
}
