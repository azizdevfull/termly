# Contributing to Termly

Thanks for your interest! Termly is early; check [ROADMAP.md](ROADMAP.md) for
what is being built now.

## Workflow

1. Open an issue before large changes.
2. Branch from `main`, keep pull requests small and focused.
3. Make sure all CI checks pass locally (see README).
4. Add tests for new behavior, especially anything in the policy or vault code.

## Security-sensitive code

Changes touching the vault, credential handling, the policy engine or MCP tools
need extra care:

- Secrets must never reach logs, errors, the frontend or MCP responses.
- Default to the safer behavior (`ask`, deny) when unsure.
- Explain the threat model in the pull request.

Report vulnerabilities privately; see [SECURITY.md](SECURITY.md).
