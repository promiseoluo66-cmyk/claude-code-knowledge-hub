# Claude Code Knowledge Hub

A curated, source-attributed learning and engineering workspace for understanding CLI coding agents and building an independent agent runtime with a configurable model brain.

**Primary objective:** learn from the four public research repositories listed below, extract reusable architectural lessons, and build a clean, independently authored agent foundation. This repository is not a copy or redistribution of Claude Code.

## What is included

- Source register and comparison of the four reference repositories.
- Agent architecture map: CLI, orchestration loop, tools, permissions, context, memory, providers, and verification.
- Wekoya Bridge + DeepSeek integration notes and a minimal Python smoke-test client.
- Security, licensing, and provenance rules.
- A verified assembly map selecting one runtime candidate and documenting which overlapping systems to retain.
- A ready-to-use Wekoya Bridge DeepSeek provider configuration template.
- A staged implementation roadmap and contributor instructions.

## Reference repositories

1. [JrCx7scC/claude-code-source](https://github.com/JrCx7scC/claude-code-source)
2. [T-Lab-CUHKSZ/claude-code](https://github.com/T-Lab-CUHKSZ/claude-code)
3. [oboard/claude-code-rev](https://github.com/oboard/claude-code-rev)
4. [sanbuphy/learn-coding-agent](https://github.com/sanbuphy/learn-coding-agent) — the supplied `sanbuphy/claude-code-source-code` URL redirects to this repository.

Read [docs/SOURCE_REGISTER.md](docs/SOURCE_REGISTER.md) and [docs/ASSEMBLY_MAP.md](docs/ASSEMBLY_MAP.md) before using any reference material. The assembly map records the runtime selection, duplicate-code findings, existing integration points, and acceptance gates. The projects have different completeness, provenance, and licensing claims.

## Quick start: Wekoya Bridge DeepSeek brain smoke test

Requires Python 3.10+.

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
```

Set these environment variables in your shell or local secret manager:

- `WEKOYA_API_KEY`: your private Bridge key (starts with `wk_live_`)
- `WEKOYA_BASE_URL`: `https://wekoya-api.wekoya.tech/v1`
- `WEKOYA_MODEL`: `deepseek-v4-flash` (confirm current availability in the public model catalogue)

Then run:

```bash
python -m src.brain --list-models
python -m src.brain --prompt "Reply with exactly: brain online"
```

Never put a real key in source code, a commit, an issue, a screenshot, or a chat message. See [docs/WEKOYA_ROUTER.md](docs/WEKOYA_ROUTER.md).

## Assemble the four complete reference repositories

The repository includes a manual GitHub Actions workflow that fetches all four upstream projects into separate folders, including Git history, branches/tags, submodules, and Git LFS objects where available, then creates one downloadable ZIP artifact.

To run it:
1. Open the **Actions** tab.
2. Select **Assemble complete reference bundle**.
3. Tap **Run workflow**.
4. Open the completed run and download the artifact named **Claude-Code-Complete-Reference-Bundle**.

The archive is a snapshot of the upstream repositories at the time the workflow runs. It does not combine their source files into one executable application or change their licences. Read each repository's own notices before reusing code.

## Current scope

The independent coding-agent runtime is being developed on branch `assembly/phase-1-integration`; `main` is kept separate. The `runtime/` directory contains the working Node.js ESM implementation: a multi-turn agent loop, streaming Anthropic Messages API client for GonkaRouter, workspace file tools, guarded patch editing, Git inspection and approval-gated local commits, permission checks, local MCP stdio integration, sessions, project memory, workspace skills, context estimation and explicit compaction.

The worker broker supports Wekoya Bridge (default) and GonkaRouter (optional). Select with `WORKER_PROVIDER=wekoya|gonka`; configure `WEKOYA_API_KEY` only in the trusted parent environment. Wekoya uses the OpenAI-compatible Chat Completions endpoint and the `deepseek-v4-flash` model by default. Non-streaming requests are capped at the provider's documented 25-second limit. See [docs/WEKOYA_ROUTER.md](docs/WEKOYA_ROUTER.md). **No live provider request has been made**; mocked tests do not verify key access, balance, or model availability.

The four upstream repositories remain research references. Do not merge or redistribute their code merely because it is available; follow the provenance and licensing rules in the docs.

## Repository structure

```text
.
├── README.md
├── AGENTS.md
├── .env.example
├── .gitignore
├── requirements.txt
├── src/
│   └── brain.py
├── tests/
│   └── test_brain.py
├── docs/
│   ├── ARCHITECTURE.md
│   ├── GONKA_DEEPSEEK.md
│   ├── ROADMAP.md
│   ├── SAFETY_AND_LICENSES.md
│   └── SOURCE_REGISTER.md
└── .github/workflows/
    └── tests.yml
```

## Status

- [x] Research register, architecture notes, and provenance/licensing boundaries.
- [x] Independent agent runtime, provider configuration, streaming loop, and mock provider tests.
- [x] Workspace tools, patch validation, permission gates, Git tools, and MCP stdio support.
- [x] Session controls, project memory, skills, context budget, and explicit compaction.
- [x] CI syntax check, clean dependency installation, production dependency audit, and runtime regression suite (76 tests passed after Stage 5 settings portability was added).
- [x] Hard-block dangerous commands before any approval callback; regression tests cover CLI option bypasses.
- [x] Add adversarial, timeout/recovery, and interrupted-write regression tests.
- [x] Verify clean installation/setup and a complete mocked coding task end to end.
- [ ] Make one live provider request only after the user explicitly approves it.
- [x] Complete Stage 5 local CLI usability and safe settings portability; live provider verification remains pending explicit approval. Stage 5 is complete; Stage 3 command allowlisting/audit-record expansion remains open.
