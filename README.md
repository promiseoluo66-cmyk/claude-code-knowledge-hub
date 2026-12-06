# Claude Code Knowledge Hub

A curated, source-attributed learning and engineering workspace for understanding CLI coding agents and building an independent agent runtime.

**Primary objective:** study public research repositories for architectural lessons and build an independently authored agent foundation. This repository is not a copy or redistribution of Claude Code.

## What is included

- Source register and comparison of four public reference repositories.
- Independent Node.js coding-agent runtime in `runtime/`.
- Wekoya Bridge + DeepSeek integration using the OpenAI-compatible Chat Completions API.
- Security, licensing, and provenance rules.
- Architecture map, implementation roadmap, and contributor instructions.
- Mocked tests for provider transport, tool calls, permissions, worker isolation, and failure handling.

## Reference repositories

1. [JrCx7scC/claude-code-source](https://github.com/JrCx7scC/claude-code-source)
2. [T-Lab-CUHKSZ/claude-code](https://github.com/T-Lab-CUHKSZ/claude-code)
3. [oboard/claude-code-rev](https://github.com/oboard/claude-code-rev)
4. [sanbuphy/learn-coding-agent](https://github.com/sanbuphy/learn-coding-agent) — the supplied `sanbuphy/claude-code-source-code` URL redirects to this repository.

Read [docs/SOURCE_REGISTER.md](docs/SOURCE_REGISTER.md) and [docs/ASSEMBLY_MAP.md](docs/ASSEMBLY_MAP.md) before using reference material. The reference projects have different completeness, provenance, and licensing claims. Do not reuse code unless its licence and notices permit the intended use.

## Provider configuration

The runtime uses **Wekoya Bridge as its only model provider**. DeepSeek is selected through Bridge; this is not a direct DeepSeek API integration.

- Base URL: `https://wekoya-api.wekoya.tech/v1`
- Endpoint: `POST /chat/completions`
- Authentication: `Authorization: Bearer <WEKOYA_API_KEY>`
- Default model: `deepseek-v4-flash`

Set `WEKOYA_API_KEY` only in the trusted parent environment or a private secret manager. Never commit it, include it in prompts, or pass it to child workers. The tracked `.env.example` contains placeholders only.

See [docs/WEKOYA_ROUTER.md](docs/WEKOYA_ROUTER.md) for the API contract and safeguards. Wekoya requests can incur charges. No live provider request is made by the test suite; do not make a live request, top up, or activate billing without the owner's explicit approval.

## Assemble the four reference repositories

The manual GitHub Actions workflow **Assemble complete reference bundle** fetches the four upstream projects into separate folders and creates a downloadable ZIP artifact. It does not merge their source files into the executable runtime or change their licences. Read each repository's notices before reuse.

## Current scope

The independent coding-agent runtime is developed on branch `assembly/phase-1-integration`; `main` remains separate. The `runtime/` directory contains a Node.js ESM implementation with a multi-turn agent loop, Wekoya Chat Completions transport, workspace tools, guarded patch editing, Git inspection and approval-gated local commits, permission checks, local MCP stdio integration, sessions, project memory, workspace skills, context estimation, and explicit model-assisted compaction.

The parent process owns the Wekoya credential and brokers child-worker inference. Child workers do not receive provider credentials. Worker roles, tool permissions, request sizes, timeouts, call counts, cancellation, and response shapes are bounded. No live provider request has been made; mocked tests do not verify key access, balance, or model availability.

## Repository structure

```text
.
├── README.md
├── AGENTS.md
├── .env.example
├── .gitignore
├── config/
├── docs/
├── runtime/
│   ├── src/
│   └── test/
└── .github/workflows/
```

## Status

- [x] Research register, architecture notes, and provenance/licensing boundaries.
- [x] Independent agent runtime and Wekoya Bridge provider integration.
- [x] Workspace tools, patch validation, permission gates, Git tools, and MCP stdio support.
- [x] Session controls, project memory, skills, context budget, and explicit compaction.
- [x] Isolated worker processes, task worktrees, role-based permissions, and parent-brokered model calls.
- [x] Mocked provider, streaming, cancellation, timeout, worker isolation, and security regression tests.
- [ ] One live provider request, only after the owner explicitly approves it.
