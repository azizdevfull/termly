# Changelog

Newest first. Termly shows this file on its "What's new" page, and the top
section becomes the release notes and the update prompt.

Format: `## <version> — <YYYY-MM-DD>`, then `### New`, `### Improved` or
`### Fixed`, then one `- ` line per change. Shortcuts go in backticks
(`Ctrl+Shift+D`). A trailing `[try:<action>]` adds a "Try it" button in the app
(see `app/src/views/whats-new.tsx`); it is removed from the release notes.

## 0.20.0 — 2026-12-31

### New

- **Server health.** CPU, memory, the fullest disk and failed services of all your hosts on one page: click Health in the status bar. Made to be light on servers: Termly never connects by itself, so you see the last answers until you refresh. Hosts you are already connected to update every 30 seconds while the page is open. CPU, memory and services need a Linux server. [try:health]

## 0.19.0 — 2026-12-30

### New

- **Work with AI in your terminal.** Press “Share with AI” in a terminal (`Ctrl+Shift+L`) and ask your agent about the error on screen. It can offer the next command as grey text: `Tab` types it, and it runs only when you press Enter. Agents see a terminal only while you share it. Reconnect your agents so they see the new tools.
- **Replay what an agent did.** Watch a session again: commands, reasons, your approvals, file changes and output. Save it as one web page to share; server names and IP addresses are hidden unless you turn that off. File changes are recorded from this version on. [try:replay]

## 0.18.0 — 2026-12-29

### New

- **Your own shortcuts.** Settings → Shortcuts changes the keys of the terminal and the app, copy and paste included. [try:shortcuts]
- **Search in the terminal.** `Ctrl+F` finds text in the output, with match case and regular expressions. The key no longer reaches the server; if you use it in vim or the shell, choose another one in Shortcuts.
- **Agents can download files.** With `download_file` an agent copies a file from a server into your Downloads folder. It always asks first and never replaces a file.
- **Clean up old file copies.** Right-click a host and choose “Old file copies…” to see the `.termly-bak` copies left by file changes and delete the ones you pick.

## 0.17.0 — 2026-12-28

### New

- **Secrets stay hidden from agents.** Private keys, access tokens, passwords in URLs and values such as `DB_PASSWORD` show up as [REDACTED] in what agents read and in the activity log. Termly cannot recognise every secret, so stay careful with what you let agents read.
- **Undo an agent's file change.** Open the change in AI activity and choose "Undo…": Termly shows the difference and puts the previous version back. You can undo the undo, too. [try:activity]
- **Allow for 1 hour, or always.** The arrow next to Approve lets the exact same command run without asking again. Risky commands, root commands and file changes still ask every time.
- **Approve a whole plan at once.** An agent can send up to 10 steps together (`run_plan`). You see every command and file change, approve once, and Termly stops at the first step that fails. Reconnect your agents so they see the new tool.

### Improved

- The color scheme you choose now colors the whole app, not only the terminal. [try:settings]

### Fixed

- Two changes to the same file within one second no longer share a backup copy.

## 0.16.1 — 2026-12-25

### New

- **Save as root in the editor.** When your login may not change a file, such as one in /etc/nginx, Termly offers to save it with sudo. The file keeps its owner and permissions. The sudo password comes from the host's settings.

### Improved

- **Agents' tunnels close by themselves.** After 1 hour unless the agent asks for another time, 8 hours at most. The approval shows how long.
- **Lighter on your servers.** When an agent looks for what fills a directory, the search runs at the lowest priority and stops after 20 seconds where the server has `timeout`.

## 0.16.0 — 2026-12-25

### New

- **Port forwarding.** Reach a service only the server can see, such as its MySQL or Redis, from a port on this computer, or open a SOCKS5 proxy through the server. Right-click a host → "Port forwarding…", save it once and turn it on with one click. If the connection drops, Termly reconnects when a program uses the port. [try:ports]
- **Tunnels for AI agents.** An agent can ask to open a port to a service on the server (`open_tunnel`) and closes it when done. It always needs your approval, and Stop all closes every tunnel agents opened. Termly does not see what goes through a tunnel.
- `LocalForward` and `DynamicForward` in ~/.ssh/config are imported with new hosts.

## 0.15.1 — 2026-12-25

### Improved

- The "What's new" page is now in Uzbek too, for every version.

### Fixed

- Dates in Uzbek now read 25.12.2026 instead of "2026 M12 25".

## 0.15.0 — 2026-12-25

### New

- **Termly in Uzbek.** Choose English or Oʻzbekcha in Settings. It covers the app, error messages, the tray, notifications and the Telegram bot, and follows the system language on the first start. [try:settings]
- **Support Termly.** The heart button in the title bar shows who makes Termly, with links to star it on GitHub, report a problem or send an idea. [try:support]

## 0.14.0 — 2026-12-25

### New

- **Edit files in place.** Double-click a text file in the file manager (or press `Enter`, or right-click and choose Edit) to open it in a tab, on a server or on this computer. Syntax highlighting for about 20 languages, search with `Ctrl+F`, and `Ctrl+S` to save. For UTF-8 text up to 2 MB.
- **No silent overwrites.** If the file changed on the server while you were editing, Termly shows the difference and lets you choose. If the connection drops, your text stays open and the next save reconnects.
- Termly asks before closing a tab, quitting or updating with unsaved changes.

### Improved

- Double-clicking a file now opens it instead of copying it to the other side. To copy, drag it or use Upload and Download.

## 0.13.0 — 2026-12-24

### New

- **File manager (SFTP).** Browse a host's files next to this computer's: use the folder button on a host, its right-click menu, or `Ctrl+K`. Drag files and folders from one side to the other to copy them, or use Upload and Download.
- **Transfers you can follow.** Each copy shows progress and speed and can be cancelled. A failed or cancelled download leaves no half-written file, and Termly asks before replacing anything with the same name.
- Rename (`F2`), delete (`Del`), new folder, show or hide dotfiles, and a path bar you can type into. Files tabs come back when Termly restarts.

## 0.12.0 — 2026-12-18

### New

- **Command results in Telegram.** Once an approved command ends, its approval message shows the exit status, how long it took and the output, with a Details button for the rest. [try:settings]
- **More from the Telegram bot.** `/history` lists recent commands with their results (tap a number for the full output), `/failed` shows failures and denials, `/find nginx` searches the history, `/pending` brings waiting approvals back to the bottom of the chat, `/stats` counts the last 24 hours, `/hosts` lists hosts and their access, and `/status` now also shows agent access and agents. `/help` lists everything.
- **Hear about commands that ran without asking.** Choose Off, Failures or All in Settings or with `/notify` in the bot. Failures (the default) covers failed, denied and non-zero exits.
- **Kill switch from the phone.** `/stop` turns agent access off after a confirmation. It can only turn access off; turn it on again in Termly.

## 0.11.0 — 2026-12-13

### New

- Turn Telegram approvals on and off: use the "Send approval requests to Telegram" switch in Settings, or send `/off` and `/on` to your bot (`/status` shows which). Termly still asks in its own window either way.

## 0.10.1 — 2026-12-04

### Fixed

- macOS: the menu bar icon is now a plain monochrome "t." like other menu bar icons, and follows light and dark mode, instead of the full-color app icon.

## 0.10.0 — 2026-12-04

### New

- **Approve from your phone.** Connect your own Telegram bot in Settings (create one with @BotFather, paste its token, then send the one-time code to it). Approval requests then also arrive in Telegram with Approve and Deny buttons, so you can let an agent continue while you are away from the computer. Only your linked chat is obeyed, the bot token stays in the OS keychain, and the message shows when a request was answered or timed out. The request text passes through Telegram's servers. [try:settings]
- **Touch ID / Windows Hello for saved passwords.** Turn on "Require Touch ID (Windows Hello) for saved passwords" in Settings and Termly asks you to confirm before it uses a saved password, key passphrase or sudo password, for your terminals and for AI agents alike. One confirmation lasts 15 minutes. [try:settings]

## 0.9.2 — 2026-12-04

### Fixed

- Long dialogs now scroll. Settings was cut off at the bottom, which hid "Keep running in the background"; "Connect an agent" and "Snippets" had the same problem on smaller windows. [try:settings]

## 0.9.1 — 2026-12-04

### Fixed

- macOS: Termly no longer asks for your Mac password when it starts. It used to read the Keychain just to show which hosts have a saved password; now it reads a password only when it connects.
- macOS: the app is now signed with the same Termly certificate in every release, so once you choose "Always Allow" for its Keychain prompt, updates stop asking again. The first launch of 0.9.1 asks one last time.
- macOS: text fields no longer autocorrect or capitalize what you type ("root" stays "root").

## 0.9.0 — 2026-12-03

### New

- **Keep running in the background.** Turn on "Keep running in the background" in Settings and closing the window leaves Termly in the system tray (menu bar on macOS), so AI agents can still reach your servers. Approval requests arrive as system notifications while the window is hidden. Open or quit Termly from the tray icon.

## 0.8.2 — 2026-12-03

### Fixed

- `as_root` now works from agents that still have the tool list from before 0.8.0 (they send it as text, "true").

## 0.8.1 — 2026-12-03

### Fixed

- An agent that types `sudo` itself (and so gets "a password is required") is now told to pass `as_root` instead, and to have you reconnect Termly in its MCP settings if it does not see that option yet. Agents started before 0.8.0 keep the old tool list until they reconnect.

## 0.8.0 — 2026-12-03

### New

- **Root commands for AI agents.** On servers where you log in as a regular user, agents can now run commands, read, write and upload files as root (`as_root`), and the built-in Docker and service tools use sudo too. In the host's settings, "Root commands (sudo)" tells Termly where sudo gets its password: none (NOPASSWD), your login password, or a separate sudo password kept in the OS keychain. Agents never see the password, and changes they ask to make as root always wait for your approval, marked "as root". [try:new-host]

## 0.7.1 — 2026-12-02

### New

- **What's new.** Every version's changes on one page. Click the version in the status bar, or search "What's new" in the command palette (`Ctrl+K`).

### Fixed

- **Server key has changed.** The warning now has a way forward when a server was reinstalled: "The server was reinstalled…" → "Replace key and connect" records the new key after a second confirmation. Termly keeps it in its own file and never edits ~/.ssh/known_hosts. The Retry button, which could only fail again, is gone from this warning.

## 0.7.0 — 2026-12-02

### New

- **Split panes.** Up to 4 terminals in one tab: `Ctrl+Shift+D` splits right, `Ctrl+Shift+E` splits down, `Ctrl+Shift+→` moves between panes, `Ctrl+W` closes the focused pane. Right-click a host → "Open in split" to put another server next to the current one. [try:split]
- **Broadcast.** `Ctrl+Shift+B` sends what you type to every pane of the tab, for running the same thing on several servers. [try:broadcast]
- **Snippets.** Save commands you use often and run them with `Ctrl+Shift+S`, in the focused pane, every pane of the tab, or every open terminal. [try:snippets]
- **Auto-reconnect.** When a connection drops, the terminal reconnects by itself with growing pauses, and right away when the network comes back. Dead connections are noticed in about 45 seconds.
- **Session restore.** Tabs and split panes you had open come back when you start Termly. Both can be turned off in Settings. [try:settings]
- **Jump hosts.** Connect through a bastion: pick another saved host as the jump host (chains work too). `ProxyJump` in ~/.ssh/config is imported. AI agents use the same route. [try:new-host]

## 0.6.2 — 2026-12-02

### Fixed

- `upload_file` with a `mode` now works on macOS and BSD servers (their chmod took the `--` separator for a file name).

## 0.6.1 — 2026-12-02

### Fixed

- The host and tag picker in agent rules now uses Termly's own dropdown, so it is no longer white in dark mode.

## 0.6.0 — 2026-12-02

### New

- **One token per agent.** Add Claude Code, Claude Desktop, Cursor and others as separate agents. Each shows by name in approvals and the activity log, and can be turned off, given a new token or removed on its own; turning one off stops what it is doing at once. Your existing setup keeps working as the "Default" agent. [try:agents]
- **Your own rules.** Per host, per tag or everywhere: always ask, allow or deny a command or path pattern (`docker compose * restart`, `/etc/nginx/*`). Blocked commands stay blocked, read-only hosts stay read-only, and allow rules never match chained commands. [try:agents]
- **read_file.** Agents can read files with line numbers, page by page. Files that may hold secrets (private keys, .env, /etc/shadow, cloud credentials) need your approval, and so do commands that read them.
- **upload_file.** Agents can upload files they send, or files from your computer (always asks first). Missing folders are created, existing files are backed up, and the SHA-256 is checked after upload.

## 0.5.3 — 2026-12-02

### Fixed

- "Trust and connect" on a first connection now works even when ~/.ssh/known_hosts has lines Termly can't read (hashed, wildcard, @cert-authority or unusual key types); before, the prompt came back again and again.
- If a host key check fails for another reason, Termly now shows the reason instead of repeating the prompt.

## 0.5.2 — 2026-12-02

### Fixed

- Dragging hosts between folders now works on Windows (the window no longer swallows drag events).
- The installer now tells Windows to refresh cached icons, so the new Termly logo shows in the taskbar and Start menu after an update.
- Releases are published only after every platform is uploaded, so macOS no longer sees "None of the fallback platforms were found" while a release is still building.

## 0.5.1 — 2026-12-02

### Fixed

- "Could not listen on 127.0.0.1:47821" on Windows: Termly now runs as a single instance (opening it again brings the existing window forward), waits for a closing copy to free the port, and if another program owns the port it switches to a free one and tells you to copy the agent setup again.

## 0.5.0 — 2026-12-02

### New

- **Folders.** Create, rename and remove folders in the host list, drag hosts between them, or use "Move to folder" in the right-click menu. A "Folder" field in the host editor, and a + button to add a host straight into a folder.
- **Right-click menu on hosts.** Open a terminal, test, edit, move or delete.

### Improved

- New logo: a lowercase "t" with a blinking cursor.
- Agents see each host's folder, so you can say "check every server in Production".

## 0.4.0 — 2026-12-02

### New

- **AI agents (MCP).** Agents can work on your servers through Termly. "Connect an agent" sets up Claude Code, Claude Desktop and Cursor in one click; agents see host aliases only, never addresses, keys or passwords. [try:agents]
- **Read tools.** System overview, disk usage, processes, services, logs, network, HTTP timing check, Docker containers and logs.
- **Change tools.** Run a command, write a file, restart a service or container.
- **Approvals.** A popup with the agent's reason: edit a command before it runs, or see a diff before a file is written (the old file is backed up). Risky commands always ask, even on "auto" hosts; catastrophic ones are refused.
- **AI activity panel.** `Ctrl+Shift+A` opens it, with search, a persistent audit log, and a kill switch that stops everything at once. [try:activity]
- **Command palette and shortcuts.** `Ctrl+K` palette, `Ctrl+W` close tab, `Ctrl+T` quick-open a terminal, `Ctrl+Tab` / `Ctrl+1` switch tabs, `Ctrl+,` settings, `Ctrl+=` / `Ctrl+-` font size, `Ctrl+Shift+C` / `Ctrl+Shift+V` copy and paste, and `Ctrl+C` copies when text is selected. [try:palette]

## 0.2.3 — 2026-12-02

### New

- **Color schemes.** Settings (gear icon, top right) lets you pick one: Match app, Termly Dark/Light, Tokyo Night, Catppuccin Mocha, One Dark, Dracula, Nord, GitHub Light, Solarized Light. [try:settings]
- Font size and cursor style (bar, block, underline) are adjustable and apply to open tabs instantly.

### Improved

- New terminal colors: a full 16-color palette tuned to match Termly, so `ls`, git and prompts look crisp in both dark and light themes.

## 0.2.2 — 2026-12-02

### Improved

- Faster terminal: keystrokes are sent immediately instead of being held back by TCP batching (Nagle), so typing over SSH feels like a native terminal.
- Fast typing and pastes keep their exact order.

## 0.2.1 — 2026-12-02

### Improved

- Update prompts now appear on their own: Termly checks at startup, every 30 minutes and when you return to the window.
- "Later" hides an update for 12 hours instead of skipping that version for good.

## 0.2.0 — 2026-12-02

### New

- **SSH terminals.** Double-click a host (or the terminal icon) to open an interactive shell in a tab, with resize and reconnect.
- "Browse…" button to pick a private key file, including keys under \\wsl.localhost.

### Improved

- On Windows, keys that live only in WSL (~/.ssh inside your distro) are tried automatically when the Windows keys are refused.

## 0.1.2 — 2026-12-02

### New

- **Test connection.** Check any host from the editor or the host list, with latency, login method and server OS.
- Server keys are verified against ~/.ssh/known_hosts; new servers show their fingerprint for you to confirm, and changed keys are blocked.

### Improved

- "Agent / default" login now works like ssh: ssh-agent or Pageant first, then ~/.ssh/id_ed25519, id_ecdsa, id_rsa.

## 0.1.1 — 2026-12-02

### New

- **Hosts.** Add, edit and delete servers; passwords and key passphrases are kept in the OS keychain. [try:new-host]
- Import hosts from ~/.ssh/config in one click. [try:import]
- Per-host AI agent access level: read-only, ask or auto.
- Automatic updates: Termly checks GitHub Releases and installs new versions in one click.

## 0.1.0 — 2026-12-01

### New

- First development build.
