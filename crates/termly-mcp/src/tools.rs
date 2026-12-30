//! Tool catalogue. Read-only tools run fixed commands; agent input only
//! fills validated, shell-quoted slots, so it cannot change what runs.

use std::time::Duration;

use serde_json::{Map, Value, json};

use serde::Serialize;
use sha2::{Digest, Sha256};

use termly_core::Target;
pub use termly_core::sudo::{quote, root_command};

use crate::policy::{Risk, ToolKind, classify_command, classify_read, classify_write};
use crate::redact::MARKER;

pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);
pub const MAX_TIMEOUT: Duration = Duration::from_secs(300);
/// Largest file `write_file` accepts.
pub const MAX_WRITE_BYTES: usize = 512 * 1024;
/// Largest file `upload_file` accepts from this computer.
pub const MAX_UPLOAD_BYTES: u64 = 25 * 1024 * 1024;
/// Largest file `upload_file` accepts inline as base64 (decoded size).
pub const MAX_INLINE_UPLOAD_BYTES: usize = 5 * 1024 * 1024;
/// How long a tunnel stays open by default and at most, in minutes.
const TUNNEL_MINUTES: u64 = 60;
const MAX_TUNNEL_MINUTES: u64 = 480;
/// Enough for the jump hosts on the way, too.
const TUNNEL_TIMEOUT: Duration = Duration::from_secs(90);
/// Less than `DEFAULT_TIMEOUT`, so what was found still arrives.
const DU_SECONDS: u64 = 20;
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(300);
/// Lines `read_file` returns by default and at most.
const READ_LINES: u64 = 500;
const MAX_READ_LINES: u64 = 2000;

pub const MIN_PLAN_STEPS: usize = 2;
pub const MAX_PLAN_STEPS: usize = 10;
/// Tools a `run_plan` step may use.
pub const PLAN_TOOLS: [&str; 14] = [
    "run_command",
    "write_file",
    "restart_service",
    "docker_restart",
    "read_file",
    "read_logs",
    "service_status",
    "http_check",
    "docker_ps",
    "docker_logs",
    "system_overview",
    "disk_usage",
    "processes",
    "network",
];

/// Static description of a tool.
pub struct ToolDef {
    pub name: &'static str,
    pub kind: ToolKind,
    pub description: &'static str,
    schema: fn() -> Value,
}

const HOST_DOC: &str = "Host alias from list_hosts";
const TERMINAL_DOC: &str = "Terminal id such as t1; may be left out when one terminal is shared";
const REASON_DOC: &str = "Why you need this; shown to the user when they approve";
const AS_ROOT_DOC: &str = "Run as root through sudo when the login user is not root. Termly \
    supplies the sudo password if the user saved one; list_hosts shows what works per host. \
    Changes as root always need the user's approval.";

fn host_only() -> Value {
    json!({
        "type": "object",
        "properties": { "host": { "type": "string", "description": HOST_DOC } },
        "required": ["host"],
        "additionalProperties": false
    })
}

pub static TOOLS: &[ToolDef] = &[
    ToolDef {
        name: "list_hosts",
        kind: ToolKind::ReadOnly,
        description: "List the servers you can reach through Termly, with their folder, tags and access level. \
            read-only: only read tools; ask: changes need the user's approval; \
            auto: changes run unless risky. Call this first.",
        schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
    },
    ToolDef {
        name: "system_overview",
        kind: ToolKind::ReadOnly,
        description: "OS, uptime and load, CPU count, memory, disks, top processes and failed \
            systemd units in one call. Start here when diagnosing a server.",
        schema: host_only,
    },
    ToolDef {
        name: "disk_usage",
        kind: ToolKind::ReadOnly,
        description: "Filesystem usage and inodes. With `path`, also the largest entries \
            directly under that directory.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "path": { "type": "string", "description": "Absolute directory to break down" }
                },
                "required": ["host"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "processes",
        kind: ToolKind::ReadOnly,
        description: "Top processes by CPU or memory.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "sort_by": { "type": "string", "enum": ["cpu", "memory"], "default": "cpu" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 15 }
                },
                "required": ["host"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "service_status",
        kind: ToolKind::ReadOnly,
        description: "systemd status and recent log lines of one service, or without `service` \
            the running and failed services.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "service": { "type": "string", "description": "Unit name, e.g. nginx or php8.3-fpm" }
                },
                "required": ["host"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "read_logs",
        kind: ToolKind::ReadOnly,
        description: "Last lines of a log. `source` is `journal` (systemd journal, optionally \
            for one `unit`) or an absolute path to a file under /var/log or ending in .log. \
            `grep` keeps only lines containing that text (case-insensitive).",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "source": { "type": "string", "description": "`journal` or an absolute log file path" },
                    "unit": { "type": "string", "description": "systemd unit, journal only" },
                    "lines": { "type": "integer", "minimum": 1, "maximum": 500, "default": 100 },
                    "grep": { "type": "string", "description": "Plain text filter" }
                },
                "required": ["host", "source"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "network",
        kind: ToolKind::ReadOnly,
        description: "Listening ports with their processes, and a socket summary.",
        schema: host_only,
    },
    ToolDef {
        name: "http_check",
        kind: ToolKind::ReadOnly,
        description: "Requests a URL from the server itself with curl and reports the status \
            code and timing breakdown (DNS, connect, TLS, first byte, total).",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "url": { "type": "string", "description": "http:// or https:// URL" }
                },
                "required": ["host", "url"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "docker_ps",
        kind: ToolKind::ReadOnly,
        description: "Docker containers (including stopped ones) and their resource usage.",
        schema: host_only,
    },
    ToolDef {
        name: "docker_logs",
        kind: ToolKind::ReadOnly,
        description: "Last log lines of a Docker container.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "container": { "type": "string", "description": "Container name or ID" },
                    "lines": { "type": "integer", "minimum": 1, "maximum": 500, "default": 100 }
                },
                "required": ["host", "container"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "run_command",
        kind: ToolKind::Mutating,
        description: "Runs a shell command on the host as its configured user, or as root with \
            `as_root` (do not write `sudo` yourself; it cannot ask for a password). On `ask` hosts \
            the user approves (and may edit) every command; risky commands always need \
            approval; catastrophic ones are refused. Prefer the read tools for diagnosis.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "command": { "type": "string", "description": "POSIX shell command" },
                    "reason": { "type": "string", "description": REASON_DOC },
                    "as_root": { "type": "boolean", "default": false, "description": AS_ROOT_DOC },
                    "timeout_seconds": { "type": "integer", "minimum": 1, "maximum": 300, "default": 30 }
                },
                "required": ["host", "command", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "run_plan",
        kind: ToolKind::Mutating,
        description: "Runs several steps in order after the user approves them all at once. Use it \
            instead of separate calls when you already know the steps, e.g. edit a config, test it, \
            reload the service, check the site. It stops at the first step that fails or exits with \
            a non-zero status, so put checks between changes. You cannot use one step's output in \
            a later one. Any step that would be refused on its own refuses the whole plan.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "reason": { "type": "string", "description": "What the plan achieves and why; shown to the user when they approve" },
                    "steps": {
                        "type": "array",
                        "minItems": MIN_PLAN_STEPS,
                        "maxItems": MAX_PLAN_STEPS,
                        "items": {
                            "type": "object",
                            "properties": {
                                "tool": { "type": "string", "enum": PLAN_TOOLS },
                                "arguments": { "type": "object", "description": "Arguments of that tool, with its `host`. `reason` may be left out." }
                            },
                            "required": ["tool", "arguments"],
                            "additionalProperties": false
                        }
                    }
                },
                "required": ["reason", "steps"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "read_file",
        kind: ToolKind::ReadOnly,
        description: "Reads a text file with line numbers, `lines` lines from `start_line`. The \
            first line gives the file's size and line count so you can page through it. Files that \
            may hold secrets (private keys, .env, /etc/shadow, credentials) need the user's approval.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "path": { "type": "string", "description": "Absolute file path" },
                    "start_line": { "type": "integer", "minimum": 1, "default": 1 },
                    "lines": { "type": "integer", "minimum": 1, "maximum": MAX_READ_LINES, "default": READ_LINES },
                    "reason": { "type": "string", "description": "Why you need it; shown if the user must approve" },
                    "as_root": { "type": "boolean", "default": false, "description": AS_ROOT_DOC }
                },
                "required": ["host", "path"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "write_file",
        kind: ToolKind::Mutating,
        description: "Writes a whole text file. The user sees a diff before approving, and the \
            previous version is kept next to it as <path>.termly-bak-<timestamp>.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "path": { "type": "string", "description": "Absolute file path" },
                    "content": { "type": "string", "description": "Full new file content" },
                    "reason": { "type": "string", "description": REASON_DOC },
                    "as_root": { "type": "boolean", "default": false, "description": AS_ROOT_DOC }
                },
                "required": ["host", "path", "content", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "upload_file",
        kind: ToolKind::Mutating,
        description: "Copies a file to the server: either a file on the user's computer \
            (`local_path`, up to 25 MiB; always needs the user's approval) or bytes you send as \
            `content_base64` (up to 5 MiB). Use write_file for text you write yourself. Missing \
            parent directories are created, an existing file is backed up as \
            <path>.termly-bak-<timestamp>, and the result reports the SHA-256 for checking.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "path": { "type": "string", "description": "Absolute destination path on the server" },
                    "local_path": { "type": "string", "description": "File on the user's computer (absolute or ~/...)" },
                    "content_base64": { "type": "string", "description": "File content, base64" },
                    "mode": { "type": "string", "description": "Octal permissions, e.g. 0644 or 0755" },
                    "reason": { "type": "string", "description": REASON_DOC },
                    "as_root": { "type": "boolean", "default": false, "description": AS_ROOT_DOC }
                },
                "required": ["host", "path", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "download_file",
        kind: ToolKind::ReadOnly,
        description: "Copies a file (up to 25 MiB) from the server into the Downloads folder of \
            the user's computer and returns the path there. It never replaces a file. Always needs \
            the user's approval. To read a text file yourself, use read_file instead.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "path": { "type": "string", "description": "Absolute file path on the server" },
                    "reason": { "type": "string", "description": REASON_DOC },
                    "as_root": { "type": "boolean", "default": false, "description": "Read the file as root through sudo when the login user may not" }
                },
                "required": ["host", "path", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "restart_service",
        kind: ToolKind::Mutating,
        description: "Restarts a systemd service (as root, with sudo when the login user is not \
            root) and shows its status afterwards.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "service": { "type": "string", "description": "Unit name" },
                    "reason": { "type": "string", "description": REASON_DOC }
                },
                "required": ["host", "service", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "docker_restart",
        kind: ToolKind::Mutating,
        description: "Restarts a Docker container.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "container": { "type": "string", "description": "Container name or ID" },
                    "reason": { "type": "string", "description": REASON_DOC }
                },
                "required": ["host", "container", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "open_tunnel",
        kind: ToolKind::Mutating,
        description: "Forwards a port on the user's computer through SSH to a TCP service the \
            server can reach, like `ssh -L`: e.g. a database that listens only on the server's \
            127.0.0.1. Then connect a local client to 127.0.0.1:<local_port>. Always needs the \
            user's approval. Termly closes the tunnel after `minutes`; call close_tunnel when you \
            are done earlier.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "host": { "type": "string", "description": HOST_DOC },
                    "target_port": { "type": "integer", "minimum": 1, "maximum": 65535, "description": "Port of the service, e.g. 3306" },
                    "target_host": { "type": "string", "default": "127.0.0.1", "description": "Name or IP address of the service as the server sees it" },
                    "local_port": { "type": "integer", "minimum": 1024, "maximum": 65535, "description": "Port on the user's computer; a free one if omitted" },
                    "minutes": { "type": "integer", "minimum": 1, "maximum": MAX_TUNNEL_MINUTES, "default": TUNNEL_MINUTES, "description": "How long you need it; the user sees this" },
                    "reason": { "type": "string", "description": REASON_DOC }
                },
                "required": ["host", "target_port", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "read_terminal",
        kind: ToolKind::ReadOnly,
        description: "What the user sees in a terminal they share with you in Termly: its last \
            lines, with what they typed and the output. Use it when they mention their terminal or \
            an error there. Works only for terminals the user shares.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "terminal": { "type": "string", "description": TERMINAL_DOC },
                    "lines": { "type": "integer", "minimum": 1, "maximum": crate::terminal::MAX_LINES, "default": 100 }
                },
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "suggest_command",
        kind: ToolKind::ReadOnly,
        description: "Shows a command in a terminal the user shares, as grey text at the prompt. \
            Tab puts it there and the user presses Enter to run it, so nothing runs by itself. \
            Waits until the user takes or dismisses it. Use it to work together in their terminal; \
            use run_command to run something yourself.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "terminal": { "type": "string", "description": TERMINAL_DOC },
                    "command": { "type": "string", "description": "One line, as the user would type it" },
                    "reason": { "type": "string", "description": "What it does and why, in one sentence; shown next to it" }
                },
                "required": ["command", "reason"],
                "additionalProperties": false
            })
        },
    },
    ToolDef {
        name: "list_tunnels",
        kind: ToolKind::ReadOnly,
        description: "Tunnels you opened with open_tunnel that are still open, with their last \
            connection error, if any.",
        schema: || json!({ "type": "object", "properties": {}, "additionalProperties": false }),
    },
    ToolDef {
        name: "close_tunnel",
        kind: ToolKind::Mutating,
        description: "Closes a tunnel you opened, and the connections in it. Needs no approval.",
        schema: || {
            json!({
                "type": "object",
                "properties": {
                    "tunnel": { "type": "string", "description": "Tunnel id from open_tunnel or list_tunnels" }
                },
                "required": ["tunnel"],
                "additionalProperties": false
            })
        },
    },
];

pub fn find(name: &str) -> Option<&'static ToolDef> {
    TOOLS.iter().find(|t| t.name == name)
}

/// `tools/list` payload.
pub fn list() -> Value {
    let tools: Vec<Value> = TOOLS
        .iter()
        .map(|t| {
            let read = t.kind == ToolKind::ReadOnly;
            json!({
                "name": t.name,
                "description": t.description,
                "inputSchema": (t.schema)(),
                "annotations": {
                    "readOnlyHint": read,
                    "destructiveHint": !read,
                    "openWorldHint": true
                }
            })
        })
        .collect();
    json!({ "tools": tools })
}

/// A validated call, ready for policy and execution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub command: String,
    pub stdin: Option<Vec<u8>>,
    pub timeout: Duration,
    pub risk: Risk,
    pub reason: Option<String>,
    /// For `write_file`: the target and new content, shown as a diff.
    pub write: Option<(String, String)>,
    /// For `upload_file`: what is copied where, shown to the user.
    pub upload: Option<Upload>,
    /// For `open_tunnel`: opened instead of running `command`.
    pub tunnel: Option<TunnelSpec>,
    /// What user rules match against: the command, or the path for file tools.
    pub subject: String,
    /// Needs the user even where rules or the access level would allow it.
    pub always_ask: bool,
    /// Runs through `sudo`: the login user is not root and the call needs root.
    /// The gateway wraps `command` after approval, so the user sees it unwrapped.
    pub as_root: bool,
}

/// A port on this computer that leads to `target` through the server.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TunnelSpec {
    pub local_port: u16,
    pub target: Target,
    /// Minutes until Termly closes it.
    pub minutes: u64,
}

impl std::fmt::Display for TunnelSpec {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "127.0.0.1:{} → {}", self.local_port, self.target)
    }
}

/// An upload as shown in the approval prompt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Upload {
    pub path: String,
    /// The file on this computer, or `None` when the agent sent the bytes.
    pub source: Option<String>,
    pub bytes: u64,
    pub sha256: String,
    pub mode: Option<String>,
}

/// Arguments of a call, with typed accessors that produce agent-readable errors.
pub struct Args<'a>(&'a Map<String, Value>);

impl<'a> Args<'a> {
    pub fn new(map: &'a Map<String, Value>) -> Self {
        Self(map)
    }

    pub fn str(&self, key: &str) -> Result<&'a str, String> {
        self.opt_str(key)?
            .ok_or_else(|| format!("missing required argument `{key}`"))
    }

    fn required(&self, key: &str) -> Result<(), String> {
        match self.0.get(key) {
            None | Some(Value::Null) => Err(format!("missing required argument `{key}`")),
            Some(_) => Ok(()),
        }
    }

    pub fn opt_str(&self, key: &str) -> Result<Option<&'a str>, String> {
        match self.0.get(key) {
            None | Some(Value::Null) => Ok(None),
            Some(Value::String(s)) if s.trim().is_empty() => Ok(None),
            Some(Value::String(s)) => Ok(Some(s.as_str())),
            Some(_) => Err(format!("`{key}` must be a string")),
        }
    }

    pub fn bool(&self, key: &str) -> Result<bool, String> {
        match self.0.get(key) {
            None | Some(Value::Null) => Ok(false),
            Some(Value::Bool(b)) => Ok(*b),
            // Clients that do not know the argument from the schema send it as text.
            Some(Value::String(s)) if s.eq_ignore_ascii_case("true") => Ok(true),
            Some(Value::String(s)) if s.eq_ignore_ascii_case("false") => Ok(false),
            Some(_) => Err(format!("`{key}` must be true or false")),
        }
    }

    pub fn int(&self, key: &str, default: u64, max: u64) -> Result<u64, String> {
        match self.0.get(key) {
            None | Some(Value::Null) => Ok(default),
            Some(v) => v
                .as_u64()
                .filter(|n| (1..=max).contains(n))
                .ok_or_else(|| format!("`{key}` must be an integer from 1 to {max}")),
        }
    }
}

fn no_control(key: &str, s: &str) -> Result<(), String> {
    if s.chars().any(char::is_control) {
        return Err(format!("`{key}` must not contain control characters"));
    }
    Ok(())
}

fn absolute_path(key: &str, s: &str) -> Result<(), String> {
    no_control(key, s)?;
    if !s.starts_with('/') || s.split('/').any(|part| part == "..") {
        return Err(format!("`{key}` must be an absolute path without `..`"));
    }
    Ok(())
}

fn unit_name(key: &str, s: &str) -> Result<(), String> {
    let ok = s.len() <= 128
        && !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "@._:-\\".contains(c));
    if ok {
        Ok(())
    } else {
        Err(format!("`{key}` is not a valid unit name"))
    }
}

fn container_name(s: &str) -> Result<(), String> {
    let ok = s.len() <= 128
        && s.starts_with(|c: char| c.is_ascii_alphanumeric())
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c));
    if ok {
        Ok(())
    } else {
        Err("`container` is not a valid container name or ID".into())
    }
}

fn reason(args: &Args<'_>) -> Result<Option<String>, String> {
    let r = args.str("reason")?;
    no_control("reason", r.replace('\n', " ").as_str())?;
    Ok(Some(r.chars().take(500).collect()))
}

/// For a command that ran `sudo` itself and got stuck at the password prompt.
pub fn plain_sudo_hint(output: &str) -> Option<&'static str> {
    const PROMPT: [&str; 4] = [
        "a password is required",
        "a terminal is required",
        "no password was provided",
        "no tty present",
    ];
    PROMPT.iter().any(|m| output.contains(m)).then_some(
        "Do not call sudo yourself: it cannot get a password here. Run the command without \
         `sudo` and pass `as_root: true`; Termly gives sudo the password the user saved. If \
         run_command has no `as_root` argument, your tool list is from an older Termly: ask \
         the user to reconnect the termly MCP server.",
    )
}

/// Explains common sudo failures, from the command's stderr.
pub fn sudo_hint(stderr: &str, password_saved: bool) -> Option<&'static str> {
    if stderr.contains("not in the sudoers") || stderr.contains("is not allowed to execute") {
        Some("The login user may not use sudo for this on that server.")
    } else if stderr.contains("incorrect password") || stderr.contains("Sorry, try again") {
        Some(
            "The saved sudo password was rejected. Ask the user to update it in the host's settings in Termly.",
        )
    } else if !password_saved && stderr.contains("a password is required") {
        Some(
            "sudo needs a password on that server. Ask the user to set \"Sudo for AI agents\" in the host's settings in Termly; never ask them for the password.",
        )
    } else {
        None
    }
}

/// An agent that saw a hidden value and writes the marker back would destroy it.
fn no_marker(text: &[u8]) -> Result<(), String> {
    if text.windows(MARKER.len()).any(|w| w == MARKER.as_bytes()) {
        return Err(format!(
            "this contains `{MARKER}`, which stands for a value Termly hid from you; writing it \
             would replace the real value. Change only the other lines, e.g. with sed through \
             run_command, or ask the user to edit the file."
        ));
    }
    Ok(())
}

/// Builds the command for a host tool. `list_hosts` is handled by the gateway.
pub fn plan(name: &str, args: &Args<'_>, is_root: bool) -> Result<Plan, String> {
    let mut plan = plan_as_user(name, args)?;
    let asked = matches!(
        name,
        "run_command" | "read_file" | "write_file" | "upload_file" | "download_file"
    ) && args.bool("as_root")?;
    let builtin = matches!(
        name,
        "docker_ps" | "docker_logs" | "restart_service" | "docker_restart"
    );
    plan.as_root = !is_root && (asked || builtin);
    // Root on request is a bigger step than the tool itself: the user decides.
    if plan.as_root && asked && name != "read_file" {
        plan.always_ask = true;
    }
    Ok(plan)
}

fn plan_as_user(name: &str, args: &Args<'_>) -> Result<Plan, String> {
    let read = |command: String| Plan {
        subject: command.clone(),
        command,
        stdin: None,
        timeout: DEFAULT_TIMEOUT,
        risk: Risk::Normal,
        reason: None,
        write: None,
        upload: None,
        tunnel: None,
        always_ask: false,
        as_root: false,
    };
    let plan = match name {
        "system_overview" => read(
            "echo '== host'; hostname; uname -srm; grep -h '^PRETTY_NAME=' /etc/os-release 2>/dev/null; \
             echo; echo '== uptime and load'; uptime; echo \"cpus: $(nproc 2>/dev/null)\"; \
             echo; echo '== memory'; free -h 2>/dev/null; \
             echo; echo '== disks'; df -hT -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null || df -h; \
             echo; echo '== top processes by cpu'; ps -eo pid,user,pcpu,pmem,etime,comm --sort=-pcpu 2>/dev/null | head -n 9; \
             echo; echo '== failed systemd units'; systemctl --failed --no-legend --plain --no-pager 2>/dev/null | head -n 20"
                .into(),
        ),
        "disk_usage" => {
            let mut cmd = "df -hT -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null || df -h; \
                           echo; echo '== inodes'; df -i -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null"
                .to_owned();
            if let Some(path) = args.opt_str("path")? {
                absolute_path("path", path)?;
                cmd.push_str(&format!(
                    "; echo; echo '== largest in {p}'; sh -c {q}",
                    p = path.replace('\'', ""),
                    q = quote(&largest_command(path))
                ));
            }
            read(cmd)
        }
        "processes" => {
            let key = match args.opt_str("sort_by")? {
                None | Some("cpu") => "-pcpu",
                Some("memory") => "-pmem",
                Some(_) => return Err("`sort_by` must be `cpu` or `memory`".into()),
            };
            let limit = args.int("limit", 15, 50)?;
            read(format!(
                "ps -eo pid,ppid,user,pcpu,pmem,rss,etime,args --sort={key} 2>/dev/null | head -n {} | cut -c 1-220",
                limit + 1
            ))
        }
        "service_status" => match args.opt_str("service")? {
            Some(service) => {
                unit_name("service", service)?;
                read(format!(
                    "systemctl status --no-pager --full -n 30 -- {} 2>&1",
                    quote(service)
                ))
            }
            None => read(
                "systemctl list-units --type=service --state=running,failed --no-pager --no-legend --plain 2>&1 | head -n 120"
                    .into(),
            ),
        },
        "read_logs" => {
            let lines = args.int("lines", 100, 500)?;
            let source = args.str("source")?;
            let filter = match args.opt_str("grep")? {
                Some(g) => {
                    no_control("grep", g)?;
                    format!(" | grep -i -F -e {} | tail -n {lines}", quote(g))
                }
                None => String::new(),
            };
            let scan = if filter.is_empty() { lines } else { 5000 };
            if source == "journal" {
                let unit = match args.opt_str("unit")? {
                    Some(u) => {
                        unit_name("unit", u)?;
                        format!(" -u {}", quote(u))
                    }
                    None => String::new(),
                };
                read(format!(
                    "journalctl --no-pager -o short-iso -n {scan}{unit} 2>&1{filter}"
                ))
            } else {
                absolute_path("source", source)?;
                if !(source.starts_with("/var/log/") || source.ends_with(".log")) {
                    return Err(
                        "`source` must be `journal`, a file under /var/log, or a path ending in .log"
                            .into(),
                    );
                }
                read(format!(
                    "tail -n {scan} -- {} 2>&1{filter}",
                    quote(source)
                ))
            }
        }
        "network" => read(
            "(ss -tulpn 2>/dev/null || netstat -tulpn 2>/dev/null) | head -n 80; echo; echo '== summary'; ss -s 2>/dev/null"
                .into(),
        ),
        "http_check" => {
            let url = args.str("url")?;
            no_control("url", url)?;
            if !(url.starts_with("http://") || url.starts_with("https://")) || url.len() > 2000 {
                return Err("`url` must be an http:// or https:// URL".into());
            }
            read(format!(
                "curl -sS -o /dev/null --max-time 20 -w 'status: %{{http_code}}\\nremote: %{{remote_ip}}\\ndns: %{{time_namelookup}}s\\nconnect: %{{time_connect}}s\\ntls: %{{time_appconnect}}s\\nfirst byte: %{{time_starttransfer}}s\\ntotal: %{{time_total}}s\\nsize: %{{size_download}} bytes\\n' -- {} 2>&1",
                quote(url)
            ))
        }
        "docker_ps" => read(
            "docker ps -a --format 'table {{.Names}}\\t{{.Image}}\\t{{.Status}}\\t{{.Ports}}' 2>&1; echo; \
             docker stats --no-stream --format 'table {{.Name}}\\t{{.CPUPerc}}\\t{{.MemUsage}}' 2>&1"
                .into(),
        ),
        "docker_logs" => {
            let container = args.str("container")?;
            container_name(container)?;
            let lines = args.int("lines", 100, 500)?;
            read(format!(
                "docker logs --tail {lines} --timestamps {} 2>&1",
                quote(container)
            ))
        }
        "run_command" | "suggest_command" => {
            let command = args.str("command")?.to_owned();
            no_marker(command.as_bytes())?;
            let secs = args.int("timeout_seconds", DEFAULT_TIMEOUT.as_secs(), MAX_TIMEOUT.as_secs())?;
            Plan {
                risk: classify_command(&command),
                subject: command.clone(),
                command,
                stdin: None,
                timeout: Duration::from_secs(secs),
                reason: reason(args)?,
                ..read(String::new())
            }
        }
        "read_file" => {
            let path = args.str("path")?;
            absolute_path("path", path)?;
            let start = args.int("start_line", 1, u64::from(u32::MAX))?.max(1);
            let lines = args.int("lines", READ_LINES, MAX_READ_LINES)?.max(1);
            let reason = match args.opt_str("reason")? {
                Some(_) => reason(args)?,
                None => None,
            };
            Plan {
                risk: classify_read(path),
                subject: path.to_owned(),
                reason,
                ..read(read_lines_command(path, start, start + lines - 1))
            }
        }
        "write_file" => {
            let path = args.str("path")?;
            absolute_path("path", path)?;
            if path.ends_with('/') {
                return Err("`path` must be a file, not a directory".into());
            }
            let content = match args.0.get("content") {
                Some(Value::String(s)) => s.clone(),
                _ => return Err("missing required argument `content`".into()),
            };
            no_marker(content.as_bytes())?;
            if content.len() > MAX_WRITE_BYTES {
                return Err(format!(
                    "`content` is larger than {} KiB",
                    MAX_WRITE_BYTES / 1024
                ));
            }
            Plan {
                command: write_command(path),
                stdin: Some(content.clone().into_bytes()),
                risk: classify_write(path),
                reason: reason(args)?,
                write: Some((path.to_owned(), content)),
                subject: path.to_owned(),
                ..read(String::new())
            }
        }
        "upload_file" => upload_plan(args)?,
        "download_file" => {
            let path = args.str("path")?;
            absolute_path("path", path)?;
            if path.ends_with('/') {
                return Err("`path` must be a file, not a directory".into());
            }
            Plan {
                timeout: UPLOAD_TIMEOUT,
                risk: classify_read(path),
                subject: path.to_owned(),
                reason: reason(args)?,
                always_ask: true,
                ..read(crate::download::read_command(path))
            }
        }
        "open_tunnel" => {
            let port = |key, default| -> Result<u16, String> {
                let n = args.int(key, default, u64::from(u16::MAX))?;
                u16::try_from(n).map_err(|_| format!("`{key}` is not a port"))
            };
            args.required("target_port")?;
            let target = Target {
                host: args.opt_str("target_host")?.unwrap_or("127.0.0.1").to_owned(),
                port: port("target_port", 0)?,
            };
            if !target.is_valid() {
                return Err("`target_host` must be a host name or an IP address".into());
            }
            // Picked now, so the user approves the port that will be opened.
            let local_port = match port("local_port", 0)? {
                0 => termly_core::tunnel::free_port(target.port)
                    .ok_or("no free port on the user's computer")?,
                p if p < 1024 => return Err("`local_port` must be 1024 or higher".into()),
                p => p,
            };
            let minutes = args.int("minutes", TUNNEL_MINUTES, MAX_TUNNEL_MINUTES)?;
            let spec = TunnelSpec {
                local_port,
                target,
                minutes,
            };
            Plan {
                // Without the local port, so rules can name the target.
                subject: format!("tunnel {}", spec.target),
                timeout: TUNNEL_TIMEOUT,
                reason: reason(args)?,
                always_ask: true,
                tunnel: Some(spec.clone()),
                ..read(format!("{spec} ({minutes} min)"))
            }
        }
        "restart_service" => {
            let service = args.str("service")?;
            unit_name("service", service)?;
            let q = quote(service);
            let command = format!(
                "systemctl restart -- {q} && sleep 1; systemctl status --no-pager -n 15 -- {q} 2>&1"
            );
            Plan {
                timeout: Duration::from_secs(90),
                reason: reason(args)?,
                ..read(command)
            }
        }
        "docker_restart" => {
            let container = args.str("container")?;
            container_name(container)?;
            Plan {
                timeout: Duration::from_secs(90),
                reason: reason(args)?,
                ..read(format!(
                    "docker restart {c} 2>&1 && docker ps -a --filter name={c} 2>&1",
                    c = quote(container)
                ))
            }
        }
        other => return Err(format!("unknown tool `{other}`")),
    };
    Ok(plan)
}

/// Sizes of the entries in `path`. Walking a big directory is heavy on the
/// disk, so it runs only when nothing else needs the CPU or the disk, and it
/// ends by itself: `du` would go on after Termly stopped waiting for it.
fn largest_command(path: &str) -> String {
    let q = quote(path);
    format!(
        "set --; \
         if command -v timeout >/dev/null 2>&1; then set -- timeout {DU_SECONDS}; fi; \
         if command -v ionice >/dev/null 2>&1; then set -- \"$@\" ionice -t -c 3; fi; \
         {{ \"$@\" nice -n 19 du -xh --max-depth=1 -- {q} 2>/dev/null; \
         case $? in 124|143) echo 'stopped after {DU_SECONDS} s to spare the server; \
         entries are missing, try a smaller directory' >&2;; esac; }} | sort -rh | head -n 25"
    )
}

/// Expands `~/` with the user's home folder.
fn expand_home(path: &str) -> Option<std::path::PathBuf> {
    let rest = path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\"));
    match rest {
        Some(rest) => {
            let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE"))?;
            Some(std::path::PathBuf::from(home).join(rest))
        }
        None => Some(std::path::PathBuf::from(path)),
    }
}

/// The reason and the steps (tool and arguments) of a `run_plan` call.
/// Steps without their own reason get the plan's.
pub type PlanSteps = Vec<(&'static ToolDef, Map<String, Value>)>;

pub fn plan_steps(args: &Args<'_>) -> Result<(String, PlanSteps), String> {
    let why = reason(args)?.unwrap_or_default();
    let Some(Value::Array(list)) = args.0.get("steps") else {
        return Err("`steps` must be a list".into());
    };
    if !(MIN_PLAN_STEPS..=MAX_PLAN_STEPS).contains(&list.len()) {
        return Err(format!(
            "a plan has {MIN_PLAN_STEPS} to {MAX_PLAN_STEPS} steps"
        ));
    }
    let mut steps = Vec::with_capacity(list.len());
    for (i, step) in list.iter().enumerate() {
        let n = i + 1;
        let tool = step.get("tool").and_then(Value::as_str).unwrap_or_default();
        let def = find(tool)
            .filter(|d| PLAN_TOOLS.contains(&d.name))
            .ok_or_else(|| format!("step {n}: `{tool}` cannot be a step of a plan"))?;
        let mut step_args = step
            .get("arguments")
            .and_then(Value::as_object)
            .cloned()
            .ok_or_else(|| format!("step {n}: `arguments` must be an object"))?;
        let own_reason = step_args.get("reason").and_then(Value::as_str);
        if own_reason.is_none_or(|r| r.trim().is_empty()) {
            step_args.insert("reason".into(), Value::String(why.clone()));
        }
        steps.push((def, step_args));
    }
    Ok((why, steps))
}

fn upload_plan(args: &Args<'_>) -> Result<Plan, String> {
    let path = args.str("path")?;
    absolute_path("path", path)?;
    if path.ends_with('/') {
        return Err("`path` must be a file, not a directory".into());
    }
    let mode = match args.opt_str("mode")? {
        Some(m)
            if m.len() >= 3 && m.len() <= 4 && m.bytes().all(|b| (b'0'..=b'7').contains(&b)) =>
        {
            Some(m.to_owned())
        }
        Some(_) => return Err("`mode` must be octal like 0644 or 755".into()),
        None => None,
    };
    let (data, source) = match (args.opt_str("local_path")?, args.opt_str("content_base64")?) {
        (Some(_), Some(_)) => {
            return Err("give either `local_path` or `content_base64`, not both".into());
        }
        (None, None) => return Err("give `local_path` or `content_base64`".into()),
        (Some(local), None) => {
            no_control("local_path", local)?;
            let file = expand_home(local)
                .filter(|p| p.is_absolute())
                .ok_or("`local_path` must be absolute or start with ~/")?;
            let meta = std::fs::metadata(&file)
                .map_err(|e| format!("cannot read {}: {e}", file.display()))?;
            if !meta.is_file() {
                return Err(format!("{} is not a file", file.display()));
            }
            if meta.len() > MAX_UPLOAD_BYTES {
                return Err(format!(
                    "{} is larger than {} MiB",
                    file.display(),
                    MAX_UPLOAD_BYTES / 1024 / 1024
                ));
            }
            let data =
                std::fs::read(&file).map_err(|e| format!("cannot read {}: {e}", file.display()))?;
            (data, Some(file.display().to_string()))
        }
        (None, Some(b64)) => {
            let clean: String = b64.chars().filter(|c| !c.is_whitespace()).collect();
            if clean.len() > MAX_INLINE_UPLOAD_BYTES / 3 * 4 + 4 {
                return Err(format!(
                    "`content_base64` is larger than {} MiB; use local_path",
                    MAX_INLINE_UPLOAD_BYTES / 1024 / 1024
                ));
            }
            let data = data_encoding::BASE64
                .decode(clean.as_bytes())
                .map_err(|e| format!("`content_base64` is not valid base64: {e}"))?;
            no_marker(&data)?;
            (data, None)
        }
    };
    let sha256 = Sha256::digest(&data)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    let local = source.is_some();
    Ok(Plan {
        command: upload_command(path, mode.as_deref()),
        timeout: UPLOAD_TIMEOUT,
        risk: if local {
            Risk::Dangerous("copies a file from this computer to the server".into())
        } else {
            classify_write(path)
        },
        reason: reason(args)?,
        write: None,
        tunnel: None,
        upload: Some(Upload {
            path: path.to_owned(),
            source,
            bytes: data.len() as u64,
            sha256,
            mode,
        }),
        subject: path.to_owned(),
        always_ask: local,
        as_root: false,
        stdin: Some(data),
    })
}

/// Creates missing parents, backs up an existing file, writes stdin, reports the hash.
/// `path` is absolute, so `chmod` needs no `--` (BSD chmod would take it as a file).
/// BSD `wc` pads its numbers, hence `tr -d ' '`.
fn upload_command(path: &str, mode: Option<&str>) -> String {
    let q = quote(path);
    let chmod = mode.map_or_else(String::new, |m| format!("chmod {m} {q}; "));
    format!(
        "set -e; d=$(dirname -- {q}); [ -d \"$d\" ] || mkdir -p -- \"$d\"; \
         {backup}cat > {q}; {chmod}echo \"wrote $(wc -c < {q} | tr -d ' ') bytes\"; \
         echo \"sha256: $( (sha256sum -- {q} 2>/dev/null || shasum -a 256 -- {q}) | cut -d' ' -f1)\"",
        backup = backup_command(path),
    )
}

/// Prints lines `from..=to` with numbers, after a size header; refuses binaries.
fn read_lines_command(path: &str, from: u64, to: u64) -> String {
    let q = quote(path);
    format!(
        "f={q}; if [ ! -e \"$f\" ]; then echo 'no such file' >&2; exit {MISSING_FILE_STATUS}; fi; \
         if [ ! -f \"$f\" ]; then echo 'not a regular file' >&2; exit 1; fi; \
         echo \"== $(wc -c < \"$f\" | tr -d ' ') bytes, $(wc -l < \"$f\" | tr -d ' ') lines; showing {from}-{to}\"; \
         if [ -s \"$f\" ] && ! head -c 8192 -- \"$f\" | grep -qI ''; then echo 'binary file; not shown'; exit 0; fi; \
         awk -v a={from} -v b={to} 'NR>=a {{ printf \"%6d  %s\\n\", NR, $0 }} NR>=b {{ exit }}' \"$f\""
    )
}

/// Copies an existing file to a new `.termly-bak-<time>` name and prints it.
pub fn backup_command(path: &str) -> String {
    let q = quote(path);
    format!(
        "if [ -e {q} ]; then t={q}.termly-bak-$(date +%Y%m%d%H%M%S); b=$t; n=0; \
         while [ -e \"$b\" ]; do n=$((n+1)); b=$t-$n; done; \
         cp -p -- {q} \"$b\"; echo \"backup: $b\"; fi; "
    )
}

/// Backs up the existing file, then replaces it with stdin.
fn write_command(path: &str) -> String {
    let q = quote(path);
    format!(
        "set -e; {backup}cat > {q}; echo \"wrote $(wc -c < {q} | tr -d ' ') bytes\"",
        backup = backup_command(path),
    )
}

/// Reads the current content of a file for the approval diff.
pub fn read_file_command(path: &str) -> String {
    let q = quote(path);
    format!("if [ -f {q} ]; then cat -- {q}; else exit 44; fi")
}

/// Exit status of `read_file_command` when the file does not exist yet.
pub const MISSING_FILE_STATUS: u32 = 44;

#[cfg(test)]
mod tests {
    use super::*;

    fn args(v: Value) -> Map<String, Value> {
        v.as_object().unwrap().clone()
    }

    #[test]
    fn quoting_survives_single_quotes() {
        assert_eq!(quote("it's"), r"'it'\''s'");
    }

    #[test]
    fn arguments_cannot_inject_commands() {
        let a = args(json!({ "host": "h", "service": "nginx; rm -rf /" }));
        assert!(plan("service_status", &Args::new(&a), true).is_err());
        let a =
            args(json!({ "host": "h", "source": "/var/log/x.log", "grep": "a'; reboot; echo '" }));
        let p = plan("read_logs", &Args::new(&a), true).unwrap();
        assert!(
            p.command.contains(r"'a'\''; reboot; echo '\'''"),
            "{}",
            p.command
        );
        let a = args(json!({ "host": "h", "source": "/etc/shadow" }));
        assert!(plan("read_logs", &Args::new(&a), true).is_err());
        let a = args(json!({ "host": "h", "source": "/var/log/../../etc/shadow" }));
        assert!(plan("read_logs", &Args::new(&a), true).is_err());
        let a = args(json!({ "host": "h", "container": "-v" }));
        assert!(plan("docker_logs", &Args::new(&a), true).is_err());
        let a = args(json!({ "host": "h", "url": "file:///etc/passwd" }));
        assert!(plan("http_check", &Args::new(&a), true).is_err());
    }

    #[test]
    fn run_command_is_classified_and_needs_reason() {
        let a = args(json!({ "host": "h", "command": "rm -rf /tmp/x" }));
        assert!(plan("run_command", &Args::new(&a), true).is_err());
        let a = args(json!({ "host": "h", "command": "rm -rf /tmp/x", "reason": "cleanup" }));
        let p = plan("run_command", &Args::new(&a), true).unwrap();
        assert!(matches!(p.risk, Risk::Dangerous(_)));
        assert_eq!(p.reason.as_deref(), Some("cleanup"));
    }

    #[test]
    fn write_file_sends_content_on_stdin() {
        let a = args(
            json!({ "host": "h", "path": "/srv/app/.env", "content": "A=1\n", "reason": "fix" }),
        );
        let p = plan("write_file", &Args::new(&a), true).unwrap();
        assert_eq!(p.stdin.as_deref(), Some(b"A=1\n".as_slice()));
        assert!(p.command.contains("cat > '/srv/app/.env'"));
        assert!(p.command.contains("termly-bak-"));
        assert_eq!(p.write, Some(("/srv/app/.env".into(), "A=1\n".into())));
    }

    #[cfg(unix)]
    #[test]
    fn disk_usage_breaks_a_directory_down() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("it's big");
        std::fs::create_dir(&sub).unwrap();
        std::fs::write(sub.join("f"), vec![b'x'; 300_000]).unwrap();
        let out = std::process::Command::new("sh")
            .arg("-c")
            .arg(largest_command(dir.path().to_str().unwrap()))
            .output()
            .unwrap();
        let text = String::from_utf8(out.stdout).unwrap();
        // `--max-depth` is GNU; elsewhere there is nothing to list.
        if cfg!(target_os = "linux") {
            assert!(text.contains("it's big"), "{text}");
        }
        assert!(out.stderr.is_empty());
    }

    #[test]
    fn tunnels_are_checked_and_always_ask() {
        let a = args(json!({ "host": "h", "target_port": 3306, "reason": "r" }));
        let p = plan("open_tunnel", &Args::new(&a), false).unwrap();
        assert!(p.always_ask && !p.as_root);
        assert_eq!(p.subject, "tunnel 127.0.0.1:3306");
        let spec = p.tunnel.unwrap();
        assert!(spec.local_port >= 1024);
        assert_eq!(p.command, format!("{spec} (60 min)"));

        for bad in [
            json!({ "host": "h", "reason": "r" }),
            json!({ "host": "h", "target_port": 3306 }),
            json!({ "host": "h", "target_port": 70000, "reason": "r" }),
            json!({ "host": "h", "target_port": 1, "local_port": 80, "reason": "r" }),
            json!({ "host": "h", "target_port": 1, "minutes": 100_000, "reason": "r" }),
            json!({ "host": "h", "target_port": 1, "target_host": "a → b", "reason": "r" }),
        ] {
            let a = args(bad);
            assert!(plan("open_tunnel", &Args::new(&a), true).is_err(), "{a:?}");
        }
    }

    #[test]
    fn root_only_when_needed_and_asked() {
        let a = args(json!({ "host": "h", "service": "nginx", "reason": "r" }));
        let p = plan("restart_service", &Args::new(&a), false).unwrap();
        assert!(p.as_root && !p.always_ask);
        assert!(p.command.starts_with("systemctl"), "{}", p.command);
        assert!(
            !plan("restart_service", &Args::new(&a), true)
                .unwrap()
                .as_root
        );

        let a = args(json!({ "host": "h", "command": "id", "reason": "r" }));
        assert!(!plan("run_command", &Args::new(&a), false).unwrap().as_root);
        let a = args(json!({ "host": "h", "command": "id", "reason": "r", "as_root": true }));
        let p = plan("run_command", &Args::new(&a), false).unwrap();
        assert!(p.as_root && p.always_ask);
        // Already root: nothing to wrap, nothing extra to ask.
        let p = plan("run_command", &Args::new(&a), true).unwrap();
        assert!(!p.as_root && !p.always_ask);
        // Reading as root follows the normal rules.
        let a = args(json!({ "host": "h", "path": "/var/log/syslog", "as_root": true }));
        let p = plan("read_file", &Args::new(&a), false).unwrap();
        assert!(p.as_root && !p.always_ask);
        let a = args(json!({ "host": "h", "command": "id", "reason": "r", "as_root": "true" }));
        assert!(plan("run_command", &Args::new(&a), false).unwrap().as_root);
        let a = args(json!({ "host": "h", "command": "id", "reason": "r", "as_root": "yes" }));
        assert!(plan("run_command", &Args::new(&a), false).is_err());
    }

    /// Runs `root_command` in a real shell with a fake `sudo` on PATH.
    #[cfg(unix)]
    fn run_as_root(
        command: &str,
        password: bool,
        stdin: &[u8],
        nopasswd: bool,
    ) -> std::process::Output {
        use std::io::Write;
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let sudo = dir.path().join("sudo");
        std::fs::write(
            &sudo,
            "#!/bin/sh\n\
             s=0\n\
             while [ $# -gt 0 ]; do case \"$1\" in -S) s=1;; -n|-k) ;; -p) shift;; --) shift; break;; *) break;; esac; shift; done\n\
             [ \"$FAKE_NOPASSWD\" = 1 ] && exec \"$@\"\n\
             if [ $s = 1 ]; then\n\
               IFS= read -r got || got=\n\
               [ \"$got\" = secret ] && exec \"$@\"\n\
               echo 'Sorry, try again.' >&2; echo \"tried: $got\" >&2; exit 1\n\
             fi\n\
             echo 'sudo: a password is required' >&2; exit 1\n",
        )
        .unwrap();
        std::fs::set_permissions(&sudo, std::fs::Permissions::from_mode(0o755)).unwrap();
        let path = format!(
            "{}:{}",
            dir.path().display(),
            std::env::var("PATH").unwrap_or_default()
        );
        let mut child = std::process::Command::new("sh")
            .arg("-c")
            .arg(root_command(command, password))
            .env("PATH", path)
            .env("FAKE_NOPASSWD", if nopasswd { "1" } else { "0" })
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(stdin).unwrap();
        child.wait_with_output().unwrap()
    }

    #[cfg(unix)]
    #[test]
    fn sudo_password_never_reaches_the_command() {
        let body = b"line 1\nit's line 2\n";
        let with_pw = [b"secret\n".as_slice(), body].concat();
        // Needs the password, and works without one: stdin arrives intact.
        for nopasswd in [false, true] {
            let out = run_as_root("cat", true, &with_pw, nopasswd);
            assert!(out.status.success(), "{out:?}");
            assert_eq!(out.stdout, body, "nopasswd={nopasswd}");
        }
        // No stdin of its own: the command sees an empty one.
        let out = run_as_root("wc -c | tr -d ' '", true, b"secret\n", false);
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "0");
        // Quotes and exit statuses survive the wrapping.
        let out = run_as_root("printf '%s' \"it's\"; exit 44", true, b"secret\n", false);
        assert_eq!(out.stdout, b"it's");
        assert_eq!(out.status.code(), Some(44));
        // A wrong password is tried once; the lines after it are not.
        let out = run_as_root("cat", true, &[b"wrong\n".as_slice(), body].concat(), false);
        assert!(!out.status.success());
        assert!(out.stdout.is_empty());
        let err = String::from_utf8_lossy(&out.stderr);
        assert!(
            err.contains("Sorry, try again") && !err.contains("line"),
            "{err}"
        );
        // Passwordless mode.
        let out = run_as_root("cat", false, body, true);
        assert_eq!(out.stdout, body);
        let out = run_as_root("cat", false, body, false);
        assert!(!out.status.success());
        assert!(sudo_hint(&String::from_utf8_lossy(&out.stderr), false).is_some());
    }

    #[test]
    fn read_file_pages_and_flags_secrets() {
        let a = args(
            json!({ "host": "h", "path": "/etc/nginx/nginx.conf", "start_line": 10, "lines": 5 }),
        );
        let p = plan("read_file", &Args::new(&a), true).unwrap();
        assert!(p.command.contains("-v a=10 -v b=14"), "{}", p.command);
        assert_eq!(p.risk, Risk::Normal);
        assert_eq!(p.subject, "/etc/nginx/nginx.conf");
        let a = args(json!({ "host": "h", "path": "/srv/app/.env" }));
        assert!(matches!(
            plan("read_file", &Args::new(&a), true).unwrap().risk,
            Risk::Dangerous(_)
        ));
        let a = args(json!({ "host": "h", "path": "relative.txt" }));
        assert!(plan("read_file", &Args::new(&a), true).is_err());
        let a = args(json!({ "host": "h", "path": "/x'; reboot; '" }));
        let p = plan("read_file", &Args::new(&a), true).unwrap();
        assert!(
            p.command.starts_with(r"f='/x'\''; reboot; '\'''"),
            "{}",
            p.command
        );
    }

    #[test]
    fn upload_from_agent_and_from_this_computer() {
        let a = args(
            json!({ "host": "h", "path": "/opt/app/run.sh", "content_base64": "aGkK", "mode": "0755", "reason": "deploy" }),
        );
        let p = plan("upload_file", &Args::new(&a), true).unwrap();
        assert_eq!(p.stdin.as_deref(), Some(b"hi\n".as_slice()));
        assert!(!p.always_ask);
        assert!(p.command.contains("chmod 0755 '/opt/app/run.sh'"));
        let up = p.upload.unwrap();
        assert_eq!(up.bytes, 3);
        assert_eq!(
            up.sha256,
            "98ea6e4f216f2fb4b69fff9b3a44842c38686ca685f3f55dc48c5d3fb1107be4"
        );

        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("bin");
        std::fs::write(&file, [0u8, 1, 2]).unwrap();
        let a = args(
            json!({ "host": "h", "path": "/opt/bin", "local_path": file.to_str().unwrap(), "reason": "r" }),
        );
        let p = plan("upload_file", &Args::new(&a), true).unwrap();
        assert!(p.always_ask && matches!(p.risk, Risk::Dangerous(_)));
        assert_eq!(p.upload.unwrap().source.as_deref(), file.to_str());

        for bad in [
            json!({ "host": "h", "path": "/x", "reason": "r" }),
            json!({ "host": "h", "path": "/x", "content_base64": "!!", "reason": "r" }),
            json!({ "host": "h", "path": "/x", "content_base64": "aGkK", "mode": "rwx", "reason": "r" }),
            json!({ "host": "h", "path": "/x", "local_path": "relative", "reason": "r" }),
            json!({ "host": "h", "path": "/x", "local_path": "/nope/none", "content_base64": "aGkK", "reason": "r" }),
        ] {
            assert!(
                plan("upload_file", &Args::new(&args(bad.clone())), true).is_err(),
                "{bad}"
            );
        }
    }

    /// Runs the generated commands in a real POSIX shell.
    #[cfg(unix)]
    #[test]
    fn file_commands_work_in_sh() {
        use std::io::Write as _;
        use std::process::{Command, Stdio};
        let sh = |cmd: &str, stdin: &[u8]| {
            let mut child = Command::new("sh")
                .args(["-c", cmd])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .unwrap();
            child.stdin.take().unwrap().write_all(stdin).unwrap();
            let out = child.wait_with_output().unwrap();
            (
                out.status.code(),
                format!(
                    "{}{}",
                    String::from_utf8_lossy(&out.stdout),
                    String::from_utf8_lossy(&out.stderr)
                ),
            )
        };
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("new dir").join("it's.sh");
        let path = target.to_str().unwrap();

        let (code, out) = sh(
            &upload_command(path, Some("0750")),
            b"line 1\nline 2\nline 3\n",
        );
        assert_eq!(code, Some(0), "{out}");
        assert!(out.contains("wrote 21 bytes"), "{out}");
        let sha = Sha256::digest(b"line 1\nline 2\nline 3\n")
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        assert!(out.contains(&format!("sha256: {sha}")), "{out}");
        use std::os::unix::fs::PermissionsExt as _;
        assert_eq!(
            std::fs::metadata(&target).unwrap().permissions().mode() & 0o777,
            0o750
        );

        let (code, out) = sh(&upload_command(path, None), b"v2\n");
        assert_eq!(code, Some(0));
        assert!(out.contains("backup: "), "{out}");

        std::fs::write(&target, "a\nb\nc\nd\n").unwrap();
        let (code, out) = sh(&read_lines_command(path, 2, 3), b"");
        assert_eq!(code, Some(0));
        assert!(out.contains("8 bytes, 4 lines"), "{out}");
        assert!(
            out.contains("     2  b\n     3  c\n") && !out.contains("  d"),
            "{out}"
        );

        std::fs::write(&target, [0u8, 159, 146, 150]).unwrap();
        assert!(
            sh(&read_lines_command(path, 1, 10), b"")
                .1
                .contains("binary file")
        );
        let missing = dir.path().join("none");
        let (code, _) = sh(&read_lines_command(missing.to_str().unwrap(), 1, 10), b"");
        assert_eq!(code, Some(MISSING_FILE_STATUS as i32));
    }

    #[test]
    fn every_tool_has_an_object_schema() {
        let list = list();
        let tools = list["tools"].as_array().unwrap();
        assert_eq!(tools.len(), TOOLS.len());
        for t in tools {
            assert_eq!(t["inputSchema"]["type"], "object", "{}", t["name"]);
        }
    }
}
