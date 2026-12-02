# Termly Roadmap

> **Termly** — open-source, local-first SSH client for Windows and macOS that lets AI agents
> operate your servers through MCP, while every risky action stays under your control.

**Tagline:** *Agents do the work. You keep the keys.*

---

## Principles

1. **Open source** — the whole client is public. Users must be able to audit what touches their SSH keys.
2. **Local-first** — hosts, keys, logs and policies live on the user's machine. No account required. Sync is optional and end-to-end encrypted.
3. **Agent never sees secrets** — agents reference hosts by alias. Keys and passwords stay inside Termly.
4. **Human approves risk** — destructive actions always require explicit approval in the UI.
5. **Everything is auditable** — every agent action is recorded and visible live.
6. **Fast and light** — Rust + Tauri, small binary, low memory.

---

## Tech stack

| Layer | Choice |
|---|---|
| App shell | Tauri 2 |
| Core | Rust, `tokio` |
| SSH | `russh`, `russh-keys` |
| SFTP | `russh-sftp` |
| MCP | `rmcp` (official Rust MCP SDK) |
| Storage | SQLite (`rusqlite` / `sqlx`) |
| Secrets | OS keychain (`keyring`) + vault encrypted with Argon2id + XChaCha20-Poly1305 |
| Frontend | React + TypeScript + Vite |
| Terminal | `xterm.js` (WebGL renderer) |
| License | Apache-2.0 (TBD) |

---

## Phase 0 — Foundation

Goal: repo is ready for contributors.

- [x] Cargo workspace: `termly-core` (SSH, vault, policy), `termly-mcp`, `termly-app` (Tauri)
- [x] React + Vite frontend wired to Tauri commands
- [x] CI: build + test on Windows and macOS (GitHub Actions)
- [x] `README.md`, `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`
- [x] Lint/format: `clippy`, `rustfmt`, `eslint`, `prettier`

## Phase 1 — MCP gateway MVP (the core product)

Goal: an agent (Claude Code / Claude Desktop / Cursor) connects to Termly and safely inspects servers.
This is the first public release.

### Host & secret management
- [x] Add / edit / delete hosts (alias, address, port, user, auth method, tags)
- [x] Import from `~/.ssh/config`
- [x] Auth: password, private key, ssh-agent / Pageant, default keys
- [x] Secrets in the OS keychain (Windows Credential Manager / macOS Keychain)
- [ ] Optional master-password vault (needed for sync, Phase 5)
- [x] Host key verification (`known_hosts`), warn on change
- [x] Test connection (latency, auth method, server OS)

### MCP server
- [ ] Transports: stdio and localhost streamable HTTP with bearer token
- [ ] One-click "Connect to Claude Code / Claude Desktop / Cursor" config generator
- [ ] Read-only tools:
  - `list_hosts` — aliases, tags, status (no secrets)
  - `get_metrics` — CPU, RAM, disk, load, uptime (agentless, via `/proc`)
  - `tail_logs` — journalctl / file tail with line limit
  - `service_status` — systemd unit status
  - `docker_ps` — containers and their state
  - `read_file` — with size limit

### Safety layer
- [ ] Per-host permission level: `read-only` / `ask` / `auto` (default: `ask`)
- [ ] Approval popup: host, exact action, agent's stated reason; Approve / Deny
- [ ] Live "AI activity" panel showing every call in real time
- [ ] Kill switch: revoke all agent sessions instantly
- [ ] Audit log (append-only, local SQLite), searchable in UI
- [ ] Timeouts, output size limits, rate limits per agent

### Wow demo
- [ ] Demo scenario: *"Why is my site slow?"* → agent checks 5 servers → finds cause → proposes fix → user clicks Approve
- [ ] Record demo video for README and launch

## Phase 2 — Agent can act

Goal: agents can change things, with guardrails.

- [ ] `run_command` tool
- [ ] Policy engine:
  - Safe allowlist auto-runs (`ls`, `cat`, `df`, `free`, `systemctl status`, ...)
  - Dangerous patterns always require approval (`rm -rf`, `dd`, `mkfs`, `shutdown`, `reboot`, `iptables`, `chmod -R`, `DROP`, ...)
  - User-editable rules per host and per tag
- [ ] Approval UI: edit command before approving
- [ ] `write_file` / `upload_file` with diff preview and automatic backup before write
- [ ] `restart_service`, `docker_restart`, `docker_logs`
- [ ] Prompt-injection hardening: tool output marked as untrusted, risky follow-ups always gated

## Phase 3 — Full SSH client

Goal: Termly is also a daily-driver SSH client for humans.

- [x] Terminal tabs: xterm.js, PTY, resize, reconnect
- [ ] Split panes, terminal themes, fonts
- [ ] Session restore and auto-reconnect
- [ ] SFTP dual-pane file manager, drag-and-drop
- [ ] Port forwarding: local / remote / dynamic (SOCKS)
- [ ] Jump host / ProxyJump
- [ ] Snippets and broadcast to multiple hosts
- [ ] Command palette (`Ctrl/Cmd+K`)
- [ ] Key generator (ed25519), Touch ID / Windows Hello unlock

## Phase 4 — VPS management

- [ ] Dashboard: live metrics graphs per host
- [ ] Health check across all hosts
- [ ] Docker and systemd panels in UI
- [ ] Provider APIs: Hetzner, DigitalOcean, Vultr — import servers, reboot, snapshot
- [ ] Rollback: offer provider snapshot before risky agent actions

## Phase 5 — Sync (optional)

- [ ] End-to-end encrypted sync between devices (server never sees plaintext)
- [ ] Self-hostable sync server

## Future — Teams (paid)

- [ ] Shared vaults and shared policies
- [ ] Roles and per-member agent permissions
- [ ] Centralized audit log
- [ ] SSO

---

## Non-goals (for now)

- Linux desktop build (may come later, Tauri makes it cheap)
- Mobile apps
- Telnet, RDP, VNC
- Built-in LLM — Termly is the bridge; the user brings their own agent

## Success metrics for first release

- Agent connects to Termly in under 2 minutes
- Zero secrets ever exposed to the agent
- Demo scenario works end to end on a real VPS
