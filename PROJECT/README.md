# Project Home — Independent Coding Agent

This folder is the project control centre. Read these three documents before making major changes:

1. [Project goal and product definition](README.md)
2. [Current achievement and remaining work](CURRENT_STATUS.md)
3. [Step-by-step completion roadmap](ROADMAP.md)

## What we are building

We are building our own independent coding agent, inspired by the useful workflow of tools such as Claude Code, but authored as our own project. The long-term goal is a standalone, beginner-friendly app that can work with a software project, understand a user's task, inspect files, plan changes, edit code safely, run checks, explain results, and use specialised helper agents when appropriate.

The current implementation is an executable Node.js CLI runtime. It is **not yet the finished standalone mobile app**. The app interface and the safest practical way to run it from an Android phone are later product stages.

## Product promise

A user should be able to give the agent a software task and have it:

- Understand the task and inspect the selected project.
- Make a clear plan before significant changes.
- Read and edit files within the permitted workspace.
- Use approved tools and helper agents with limited permissions.
- Run relevant checks and inspect the resulting changes.
- Explain what changed, what passed, what failed, and what still needs attention.
- Ask permission before risky, destructive, paid, or externally visible actions.

The agent must never treat model output as permission. The permission system, tool validation, and user approval rules remain in control.

## Fixed project decisions

- **Repository:** `promiseoluo66-cmyk/claude-code-knowledge-hub`
- **Active development branch:** `assembly/phase-1-integration`
- **Protected working boundary:** do not develop on or change `main` without a separate explicit instruction.
- **Only model provider:** Wekoya Bridge.
- **Default model:** `deepseek-v4-flash` through Wekoya Bridge; this is not a direct DeepSeek API integration.
- **Credential handling:** `WEKOYA_API_KEY` stays in the trusted parent environment; never commit or expose it, and never pass it to child workers.
- **Budget:** target $0. Do not activate billing, top up, spend credits, or use paid hosting/services without explicit approval.
- **External actions:** no automatic push, merge, deployment, publishing, purchases, or messages.
- **Phone constraint:** the owner primarily works from an Android phone and should not be required to maintain a PC or a phone-running local server.
- **Reference research:** use reference repositories for learning and architecture only; follow the provenance and licence restrictions in `docs/SOURCE_REGISTER.md`.

## Definition of complete

The project is not complete just because mocked tests pass. A first usable release needs:

1. A stable, documented runtime that installs cleanly.
2. Reliable file/tool execution with strong permission and security boundaries.
3. Verified worker/subagent orchestration, including safe handling of partial failures.
4. A user-approved end-to-end task using the configured provider, only if the owner approves any possible cost.
5. A practical standalone user interface and a tested Android access workflow.
6. Clear setup, recovery, privacy, cost, and limitation documentation.
7. A release checklist with all critical tests passing and no unresolved critical security issues.

The mobile app and live provider validation are not currently complete. See [CURRENT_STATUS.md](CURRENT_STATUS.md) and [ROADMAP.md](ROADMAP.md).
