# Termly

**Agents do the work. You keep the keys.**

Termly is an open-source, local-first SSH client for Windows and macOS that lets
AI agents (Claude Code, Claude Desktop, Cursor, …) manage your servers through
[MCP](https://modelcontextprotocol.io), while every risky action stays under your control.

> Status: early development. See [ROADMAP.md](ROADMAP.md).

## Why

Giving an agent your raw SSH key means trusting it with everything. Termly sits
in between:

- Agents address servers by alias and never see passwords or keys.
- Per-host permission levels: `read-only`, `ask`, `auto`.
- Dangerous commands always wait for your approval.
- Every agent action is shown live and written to an audit log.
- One kill switch revokes all agent sessions.

## Project layout

```
crates/termly-core   hosts, vault, policy, SSH
crates/termly-mcp    MCP gateway for AI agents
app/                 React + Vite frontend
app/src-tauri        Tauri 2 desktop shell
```

## Development

Requirements: Rust (stable), Node.js 22+, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```sh
cd app
npm install
npm run tauri dev
```

Checks run in CI:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cd app && npm run lint && npm run format:check && npm run build
```

On Linux/WSL without GTK/WebKit packages, `./scripts/check-app-linux.sh`
type-checks the Tauri crate (it cannot build the app).

## License

[Apache-2.0](LICENSE)

## Releasing

Installed apps update themselves from GitHub Releases (signed with the key in
the `TAURI_SIGNING_PRIVATE_KEY` secret).

```sh
node scripts/bump-version.mjs 0.2.0   # sets app + Cargo versions
# edit app/release-notes.md (shown in the update prompt)
git commit -am "Release 0.2.0"
git tag v0.2.0 && git push origin main v0.2.0
```
