//! Termly MCP gateway.
//!
//! Exposes the user's hosts to AI agents as MCP tools. Every call goes
//! through the policy engine; agents never receive credentials.
//! The MCP transport (stdio / localhost HTTP) lands in Phase 1.

use termly_core::PermissionLevel;

/// Name the gateway reports to MCP clients.
pub const SERVER_NAME: &str = "termly";

/// Whether a tool only reads state or can change it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolKind {
    ReadOnly,
    Mutating,
}

/// Decision for a tool call before any policy rules are applied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BaseDecision {
    Allow,
    RequireApproval,
    Deny,
}

/// Baseline gate: read-only tools always pass, mutating tools depend on
/// the host's permission level. Command-level rules refine this later.
pub fn base_decision(kind: ToolKind, level: PermissionLevel) -> BaseDecision {
    match (kind, level) {
        (ToolKind::ReadOnly, _) => BaseDecision::Allow,
        (ToolKind::Mutating, PermissionLevel::ReadOnly) => BaseDecision::Deny,
        (ToolKind::Mutating, PermissionLevel::Ask) => BaseDecision::RequireApproval,
        (ToolKind::Mutating, PermissionLevel::Auto) => BaseDecision::Allow,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_only_tools_always_allowed() {
        for level in [
            PermissionLevel::ReadOnly,
            PermissionLevel::Ask,
            PermissionLevel::Auto,
        ] {
            assert_eq!(
                base_decision(ToolKind::ReadOnly, level),
                BaseDecision::Allow
            );
        }
    }

    #[test]
    fn mutating_tools_follow_host_level() {
        assert_eq!(
            base_decision(ToolKind::Mutating, PermissionLevel::ReadOnly),
            BaseDecision::Deny
        );
        assert_eq!(
            base_decision(ToolKind::Mutating, PermissionLevel::Ask),
            BaseDecision::RequireApproval
        );
        assert_eq!(
            base_decision(ToolKind::Mutating, PermissionLevel::Auto),
            BaseDecision::Allow
        );
    }
}
