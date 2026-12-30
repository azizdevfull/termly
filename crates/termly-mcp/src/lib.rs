//! Termly MCP gateway.
//!
//! Exposes the user's hosts to AI agents as MCP tools over localhost HTTP
//! (and a stdio bridge). Every call goes through the policy engine; agents
//! see host aliases only and never receive addresses or credentials.

pub mod backups;
pub mod bridge;
pub mod change;
pub mod download;
pub mod gateway;
pub mod http;
pub mod policy;
pub mod protocol;
pub mod redact;
pub mod terminal;
pub mod tools;
pub mod undo;

pub use backups::Backups;
pub use bridge::{AgentToken, DEFAULT_AGENT, DEFAULT_PORT, McpConfig};
pub use gateway::{
    Activity, Approval, ApprovalRequest, Backend, Caller, Gateway, Grant, HostInfo, OpenTunnel,
    PlanStep, Status, WriteDiff,
};
pub use policy::{RuleAction, RuleScope, UserRule};
pub use terminal::{SharedTerminal, Suggested, Suggestion};
pub use tools::TunnelSpec;
pub use undo::{Undo, UndoPreview};

/// Name the gateway reports to MCP clients.
pub const SERVER_NAME: &str = "termly";
