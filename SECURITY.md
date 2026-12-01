# Security Policy

Termly handles SSH credentials and lets AI agents act on servers, so security
reports are taken seriously.

## Reporting a vulnerability

Please **do not** open a public issue. Use GitHub's
[private vulnerability reporting](https://github.com/azizdevfull/termly/security/advisories/new)
instead. Include steps to reproduce and the impact you expect.

You should get a response within 7 days.

## Scope

Especially relevant:

- Leaks of passwords, keys or passphrases (logs, IPC, MCP output, crash reports)
- Ways for an agent to bypass approval or permission levels
- Prompt injection through server output leading to unapproved actions
- Vault encryption weaknesses

## Supported versions

Only the latest release receives security fixes.
