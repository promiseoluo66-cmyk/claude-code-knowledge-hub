# Development roadmap

Status is tracked against the independent runtime in `runtime/`, not against the completeness of the upstream research repositories.

## Stage 0 — Knowledge base and provenance: complete
- [x] Register and compare the four reference projects.
- [x] Preserve reference trees separately; document reuse and licensing boundaries.
- [x] Document architecture, provenance, and the independent runtime decision.

## Stage 1 — Wekoya Bridge provider: implementation complete; live verification pending
- [x] Use Wekoya Bridge's OpenAI-compatible Chat Completions API as the only model provider.
- [x] Configure parent-only `WEKOYA_API_KEY`, the official Bridge base URL, and `deepseek-v4-flash`.
- [x] Add mocked request/response, Bearer authentication, malformed-response, timeout, cancellation, and credential-isolation tests.
- [x] Use the same provider contract for the main agent, context compaction, and child-worker broker.
- [x] Remove the legacy GonkaRouter provider, configuration, Python smoke-test utility, and related docs/tests.
- [ ] Store the owner's Wekoya key privately in the trusted parent environment.
- [ ] Confirm key-specific model permissions and balance before any live request.
- [ ] Run one explicitly approved, non-sensitive live prompt.

## Stage 2 — Agent core: implemented
- [x] Multi-turn orchestration with bounded turns.
- [x] Tool definitions and tool-result feedback loop.
- [x] Streaming text and tool-use response parsing.
- [x] Permission-gated operations and persistent local sessions.
- [x] Project memory, workspace skills, context budget, and explicit compaction.

## Stage 3 — Workspace tools and integrations: implemented; hardening continues
- [x] Workspace file listing, reading, searching, creation, and guarded editing.
- [x] Exact-context unified patch support with path and line checks.
- [x] Git inspection and approval-gated local commits; no push capability.
- [x] Individual executable runner; shell interpreters and dangerous commands blocked.
- [x] Approval-gated local MCP stdio integration, tool calls, timeouts, and cleanup.
- [ ] Expand command allowlisting and audit records.

## Stage 4 — Reliability and security: implemented; documented platform limits remain
- [x] Bounded provider retries, request timeouts, and cancellation.
- [x] CI syntax checks, dependency audit, and regression tests.
- [x] Adversarial workspace prompt-injection, symlink escape, and sensitive-file protections.
- [x] MCP timeout recovery and bounded metadata/results.
- [x] Atomic session persistence, restrictive permissions, and multiprocess regression coverage.
- [x] Mocked end-to-end coding task.
- [x] Document residual filesystem race and platform-specific fsync limitations.

## Stage 5 — Usability and packaging: complete
- [x] Interactive and one-shot CLI.
- [x] Phone-readable setup instructions and session controls.
- [x] Clean dependency installation, syntax checks, and runtime regression suite.
- [x] Keep v1 local; defer hosted UI because hosting, authentication, and deployment are outside the current $0/no-deployment scope.
- [x] Validated non-secret settings import/export.

## Stage 6 — Full coding subagents: implemented; integration review remains
- [x] Worker lifecycle, isolated Git worktrees, and task-specific branches.
- [x] Role-based worker permissions and allowlisted child environments.
- [x] Parent-side Wekoya provider broker; credentials remain outside child processes.
- [x] Bounded autonomous worker loop with strict tool protocol, turn/tool limits, cancellation, and mocked tests.
- [ ] Continue review and hardening before any worker result is integrated.

## Definition of a usable first release

The MVP is ready when clean setup succeeds, mocked and security regression suites pass, the runtime completes a real user-approved task against the configured provider, and limitations are documented. Clean setup and mocked end-to-end checks are intended to run in CI. Live provider verification remains pending explicit approval.

## Non-goals unless separately approved

- Unrestricted computer use.
- Automatic push, merge, deployment, publishing, or external messaging.
- Storing API keys in source code, worker processes, or logs.
- Paid services or billing activation.
- Copying restricted code from reference repositories.
