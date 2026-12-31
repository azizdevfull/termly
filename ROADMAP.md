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
- [x] Transports: localhost streamable HTTP with bearer token, plus a stdio bridge (`Termly mcp`)
- [x] One-click "Connect to Claude Code / Claude Desktop / Cursor" config generator
- [x] Read-only tools:
  - `list_hosts` — aliases, tags, access level (no addresses or secrets)
  - `system_overview` — OS, load, memory, disks, top processes, failed units
  - `disk_usage`, `processes`, `network`, `http_check`
  - `read_logs` — journalctl / log file tail with line limit and filter
  - `service_status` — systemd unit status
  - `docker_ps`, `docker_logs`
  - [x] `read_file` — paged, with line numbers; secret files (keys, `.env`, `/etc/shadow`) need approval

### Safety layer
- [x] Per-host permission level: `read-only` / `ask` / `auto` (default: `ask`)
- [x] Approval popup: host, exact action, agent's stated reason; Approve / Deny
- [x] Live "AI activity" panel showing every call in real time
- [x] Kill switch: revoke all agent sessions instantly
- [x] Audit log (append-only JSON Lines in the app data folder), searchable in UI
- [x] Timeouts, output size limits, rate limits per agent
- [x] Separate tokens per agent: name, on/off, new token or remove each one on its own

### Wow demo
- [x] Demo scenario: *"Why is my site slow?"* → agent checks 5 servers → finds cause → proposes fix → user clicks Approve
- [x] Record demo video for README (`docs/demo`)

## Phase 2 — Agent can act

Goal: agents can change things, with guardrails.

- [x] `run_command` tool
- [x] Policy engine:
  - Dangerous patterns always require approval, even on `auto` hosts (`rm`, `shutdown`, `reboot`, `kill`, `iptables`, `chmod -R`, `DROP`, `git push --force`, `curl | sh`, ...)
  - Catastrophic commands are refused outright (`rm -rf /`, `mkfs`, `dd of=/dev/sda`, fork bombs)
  - [x] User-editable rules per host and per tag (allow / always ask / deny, `*` patterns)
- [x] Approval UI: edit command before approving
- [x] `write_file` with diff preview and automatic backup before write
- [x] `upload_file` — from the agent or from this computer (always asks), SHA-256 checked
- [x] `restart_service`, `docker_restart`, `docker_logs`
- [x] Secrets hidden in tool output (tokens, keys, passwords in URLs and settings)
- [x] `download_file` into the Downloads folder (always asks)
- [x] Undo a file change from the activity panel
- [x] List and delete old `.termly-bak` copies on a host
- [x] Allow a command for 1 hour or always from the approval
- [x] `read_terminal` and `suggest_command` in a terminal the user shares
- [x] Replay of an agent's session, saved as one web page
- [x] `run_plan`: several steps, one approval, stops at the first failure
- [x] Prompt-injection hardening: tool output marked as untrusted, risky follow-ups always gated

## Phase 3 — Full SSH client

Goal: Termly is also a daily-driver SSH client for humans.

- [x] Terminal tabs: xterm.js, PTY, resize, reconnect
- [x] Terminal themes, font size, cursor style
- [x] Split panes (up to 4 per tab)
- [x] Session restore and auto-reconnect
- [x] SFTP dual-pane file manager, drag-and-drop
- [x] Built-in text editor for remote and local files
- [x] Save files as root through sudo in the editor
- [x] Port forwarding: local and dynamic (SOCKS), also for agents (`open_tunnel`, always asks)
- [ ] Remote port forwarding (`ssh -R`)
- [x] Jump host / ProxyJump (chains, imported from ~/.ssh/config)
- [x] Snippets and broadcast to multiple hosts
- [x] Command palette (`Ctrl/Cmd+K`) and customizable keyboard shortcuts
- [x] Search in the terminal (`Ctrl+F`)
- [ ] Key generator (ed25519), Touch ID / Windows Hello unlock

## Phase 4 — VPS management

- [x] Health of all hosts on one page: CPU, memory, disks, failed services (never connects by itself)
- [ ] Metrics graphs per host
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
