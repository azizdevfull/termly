# Termly

**Agents do the work. You keep the keys.**

Termly is an open-source, local-first SSH client for Windows and macOS that lets
AI agents (Claude Code, Claude Desktop, Cursor, …) manage your servers through
[MCP](https://modelcontextprotocol.io), while every risky action stays under your control.

[![An agent finds why a site is slow, the user approves the fix, and page load drops from 6.7 s to 12 ms](docs/demo/termly-demo.gif)](docs/demo/termly-demo.mp4)

*"Why is my site slow?"* Claude Code checks five servers through Termly, finds a
missing database index, and adds it only after you approve. Page load goes from
6.7 s to 12 ms. [Watch as video](docs/demo/termly-demo.mp4) (71 s). Recorded with
a real agent on five demo servers, with the UI running in a browser and a script
clicking Approve; waits are sped up where marked.

> Status: early development. See [ROADMAP.md](ROADMAP.md).

## Install

macOS (Terminal):

```sh
curl -fsSL https://raw.githubusercontent.com/azizdevfull/termly/main/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://raw.githubusercontent.com/azizdevfull/termly/main/install.ps1 | iex
```

Both install the latest release without admin rights; run again to update. Pin a
version with `TERMLY_VERSION=0.7.0` (macOS) or `$env:TERMLY_VERSION = '0.7.0'`
(Windows). If that version is already installed, nothing is downloaded
(`TERMLY_FORCE=1` reinstalls it). Installers are also on the
[Releases](https://github.com/azizdevfull/termly/releases) page, and the app
updates itself after that.

## Why

Giving an agent your raw SSH key means trusting it with everything. Termly sits
in between:

- Agents address servers by alias and never get their passwords or keys.
- Values that look like secrets are hidden in what agents read.
- Per-host permission levels: `read-only`, `ask`, `auto`.
- Dangerous commands always wait for your approval.
- Every agent action is shown live and written to an audit log.
- One kill switch revokes all agent sessions.

## Connecting an agent

1. In Termly, click **Connect an agent** (or **MCP off** in the status bar) and
   turn agent access on. The gateway listens on `127.0.0.1:47821` only.
2. Add an agent for each client (each gets its own token) and copy its setup:
   - **Claude Code:** `claude mcp add --transport http --scope user termly http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"`
   - **Claude Desktop:** runs `Termly mcp --agent <id>`, a stdio bridge to the running app.
   - **Cursor / others:** streamable HTTP URL plus the `Authorization` header.
3. Give each host an access level in its settings: `read-only`, `ask` or `auto`.

Tools: `list_hosts`, `system_overview`, `disk_usage`, `processes`,
`service_status`, `read_logs`, `read_file`, `network`, `http_check`,
`docker_ps`, `docker_logs`, `list_tunnels`, `read_terminal` (read-only),
`suggest_command` (you run it yourself), and `run_command`, `write_file`,
`upload_file`, `download_file`, `restart_service`, `docker_restart`, `run_plan`,
`open_tunnel`, `close_tunnel` (change things or copy files).

Changes on `ask` hosts wait for your approval; you can edit a command or see a
diff first. Risky commands (`rm`, `reboot`, `kill`, firewall, `DROP TABLE`, …)
ask even on `auto` hosts, and catastrophic ones (`rm -rf /`, `mkfs`, …) are
refused. Every call appears in the AI activity panel and in `audit.jsonl` in
the app data folder. **Stop all** turns access off and cancels everything in
flight. Each agent can be turned off, given a new token or removed on its own.

**Rules** (in the same dialog) refine access per host, per tag or everywhere:
`allow`, `always ask` or `deny` for a command or path pattern such as
`docker compose * restart` or `/etc/nginx/*`. The most specific rule wins.
Blocked commands stay blocked, read-only hosts stay read-only, and allow rules
never match chained commands (`a; b`, `$(…)`, pipes). Reading files that may
hold secrets and uploading files from this computer always ask.

**Fewer prompts.** The arrow next to **Approve** allows the exact same command on
that host for 1 hour (this agent) or always (all agents); take it back under
**Rules**. Risky commands, root commands and file changes have no such option
and ask every time. With `run_plan` an agent sends 2 to 10 steps at once: you see
every command and diff, approve once, and Termly stops at the first step that
fails.

**Hidden secrets.** Private keys, known token formats, passwords in URLs and
values of names such as `DB_PASSWORD` reach the agent and the audit log as
`[REDACTED]`. This is a safety net, not a guarantee: a secret in an unknown
format, or one a command encodes first, gets through.

**Undo.** Open a file change in the AI activity panel and choose **Undo…** to
compare the file with its version before the change and restore it. A file that
did not exist before is deleted. The version you replace is kept as a
`.termly-bak` copy, so an undo can be undone as well. Right-click a host →
**Old file copies…** to list these copies and delete the ones you pick.

**Downloads.** `download_file` copies a file of up to 25 MiB from a server into
your Downloads folder. It always asks, shows the size and where the file goes,
and never replaces a file. The agent cannot choose another folder.

**Work together in your terminal.** Press **Share with AI** in a terminal
(`Ctrl+Shift+L`) and your agent can read it with `read_terminal`: ask "what is
this error?" without copying anything. With `suggest_command` it offers the next
command as grey text at the prompt. `Tab` types it, `Esc` drops it, and it runs
only when you press Enter. A **Visible to AI** badge stays on while a terminal is
shared; every agent that is turned on can read it, including output from before
you shared it (up to 1000 lines). Sharing ends when you click the badge, close
the terminal or turn agent access off.

**Replay.** The clapperboard button in the AI activity panel plays back what an
agent did: each command, why, what you approved, file changes and output. Save
it as one web page that works offline. Server names and IP addresses are hidden
by default; domains, paths and secrets in an unknown format are not, so watch it
before you share it. File changes are recorded from this version on.

**Tunnels.** `open_tunnel` forwards a port on this computer to a service the
server can reach, so an agent can use, say, a database client that runs here.
It always asks, even on `auto` hosts and whatever the rules say, because Termly
cannot check what goes through the tunnel; read-only hosts refuse it. An agent
sees and closes only its own tunnels. They close when the time shown in the
approval is up (1 hour unless the agent asks otherwise, 8 at most), with **Stop all**, and when
the agent is turned off or removed.

**Root.** When the login user is not root, agents pass `as_root` to
`run_command`, `read_file`, `write_file`, `upload_file` or `download_file`, and the Docker and
service tools use sudo by themselves. "Root commands (sudo)" in a host's
settings says where sudo gets its password: nowhere (NOPASSWD only), the login
password, or a separate sudo password in the OS keychain. Termly feeds it to
sudo on stdin; agents never see it. Changes asked for as root always ask.

**Approve from your phone.** In Settings, connect a Telegram bot you create
with @BotFather and link your chat with a one-time code. Approval requests then
also arrive in that chat with Approve and Deny buttons; only the linked chat is
obeyed, and the bot token stays in the OS keychain. To pause them, turn off
"Send approval requests to Telegram" in Settings or send `/off` to the bot
(`/on` brings them back); Termly keeps asking in its own window either way.
Once an approved command ends, its message shows the exit status, duration and
output. The bot also answers `/history`, `/failed`, `/find`, `/pending`,
`/stats`, `/status`, `/hosts` and `/stop` (the kill switch: it can turn agent
access off, never on), and with `/notify` it can tell you about commands that
ran without asking (off, failures only, or all). Commands and their output pass
through Telegram's servers.

**Touch ID / Windows Hello.** "Require Touch ID (Windows Hello) for saved
passwords" in Settings asks you to confirm before Termly uses a saved password,
key passphrase or sudo password; one confirmation lasts 15 minutes.

## Shortcuts

Settings → **Shortcuts** changes the keys of the terminal (copy, paste, find,
font size) and of the app. `Ctrl+F` searches the terminal's output by default;
keys used by Termly do not reach the server, so move it if you need `Ctrl+F` in
vim.

## Port forwarding

Right-click a host → **Port forwarding** to reach a service only the server can
see (`ssh -L`), such as MySQL on its `127.0.0.1:3306`, from a port on this
computer, or to open a SOCKS5 proxy through the server (`ssh -D`). Forwards are
saved with the host and turned on with one click; `LocalForward` and
`DynamicForward` are imported from `~/.ssh/config`. Ports open on `127.0.0.1`
only, so other machines on your network cannot use them, but any program on this
computer can. If the SSH connection drops, the port stays open and Termly
reconnects when a program uses it. Remote forwarding (`ssh -R`) is not
supported yet.

## Server health

**Health** in the status bar shows CPU, memory, the fullest disk and failed
systemd services of all hosts on one page. It is made not to weigh on servers:

- Termly never connects by itself. The page shows the last answers and when they
  were read, until you refresh one host or all of them (three at a time).
- Hosts you are already connected to, by a terminal or an agent, update every 30
  seconds over that same connection, only while the page is in front.
- One check is one short command that reads `/proc`, `df` for local disks and, at
  most every 5 minutes while live, `systemctl --failed`. Nothing is installed or
  written on the server, and a check that fails is not repeated until you ask.

CPU, memory and services need Linux; other systems show their disks.

## Files (SFTP)

**Browse files** on a host (its row in the host list, or `Ctrl+K`) opens a
two-pane tab: this computer on the left, the server over SFTP on the right.
Drag files or folders from one side to the other (or onto a folder) to copy
them, or use Upload / Download. Transfers show progress and speed and can be
cancelled; a cancelled or failed download leaves no half-written file. Termly
asks before replacing anything with the same name. Rename (`F2`), delete
(`Del`), new folder, dotfiles on or off, and a path bar you can type into. It
uses the host's saved login, jump hosts and host key checks, like a terminal.

Double-click a text file (or `Enter`, or right-click → Edit) to change it in a
tab with syntax highlighting and search; `Ctrl+S` saves. If the file changed on
the server meanwhile, Termly shows the difference and asks instead of
overwriting it. Where the server allows it, a save replaces the file in one
step and keeps its owner and permissions, so a dropped connection cannot leave
half a file. The editor opens UTF-8 text up to 2 MB and saves with your login's
rights. If the login may not change the file, Termly offers to save it as root
with the host's sudo setting.

This is for you, not for agents: agents still move files only through
`upload_file` and `write_file`, with their approvals.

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

Texts in the app are in English in the code; `app/src/locales/uz.ts` holds
their Uzbek translations, and a missing one fails the type check.

## Support

Termly is free and open source. If it is useful to you,
[star it on GitHub](https://github.com/azizdevfull/termly): it helps other
people find it. Problems and ideas go to
[Issues](https://github.com/azizdevfull/termly/issues).

Made by **Azizbek Isroilov**: [azizdevfull.uz](https://azizdevfull.uz) ·
[GitHub](https://github.com/azizdevfull) ·
[YouTube](https://www.youtube.com/@azizdevfull) ·
[Telegram](https://t.me/isroilov_azizbek)

## License

[Apache-2.0](LICENSE)

## Releasing

Installed apps update themselves from GitHub Releases (signed with the key in
the `TAURI_SIGNING_PRIVATE_KEY` secret).

```sh
node scripts/bump-version.mjs 0.2.0   # sets app + Cargo versions
# add a "## X.Y.Z — date" section on top of CHANGELOG.md (release notes, update prompt, What's new page)
# and its Uzbek text to CHANGELOG.uz.md
git commit -am "Release 0.2.0"
git tag v0.2.0 && git push origin main v0.2.0
```
