# Development roadmap

Status is tracked against the independent runtime in `runtime/`, not against the completeness of the upstream research repositories.

## Stage 0 — Knowledge base and provenance: complete
- [x] Create the private repository and register all four reference projects.
- [x] Compare stated purpose, restoration caveats and reuse concerns.
- [x] Preserve reference trees separately; do not wholesale merge overlapping or uncertain-license code.
- [x] Document architecture, provenance and the assembly decision.

## Stage 1 — Provider connection: implementations complete; live verification pending
- [x] Preserve the existing GonkaRouter Anthropic Messages API client as an optional alternative.
- [x] Integrate Wekoya Bridge's OpenAI-compatible Chat Completions API in the parent worker broker.
- [x] Use parent-only `WEKOYA_API_KEY`, configurable Bridge base URL, and the documented `deepseek-v4-flash` model ID.
- [x] Add mocked request/response, bearer-authentication, malformed-response, timeout-cap, and credential-isolation tests.
- [x] Document secure key handling and provide a Wekoya configuration example.
- [ ] Add the user's Wekoya key to a trusted parent secret store (never to source code or child processes).
- [ ] Confirm key-specific model permissions and balance before any live request.
- [ ] Run one explicitly approved, non-sensitive live prompt. No live Wekoya or Gonka request has been made.

## Stage 2 — Agent core: implemented
- [x] Multi-turn orchestration with a bounded turn count.
- [x] Tool definitions and tool-result feedback loop.
- [x] Streaming text and tool-use response parsing.
- [x] Permission-gated operations and persistent local sessions.
- [x] Project memory and workspace skill discovery.
- [x] Context estimate, explicit compaction and over-budget guard.
- [x] Add adversarial workspace prompt-injection and symlink-escape regression cases; continue expanding malformed-provider-response coverage.

## Stage 3 — Workspace tools and integrations: implemented; hardening continues
- [x] Workspace file listing, reading, searching, creation and guarded editing.
- [x] Exact-context unified patch support with path and line checks.
- [x] Git inspection and approval-gated local commits; no push capability.
- [x] Hard-block dangerous commands before custom approval callbacks; tests cover Git global-option and CLI-flag bypasses.
- [x] Individual executable runner; shell interpreters and dangerous commands blocked.
- [x] Approval-gated local MCP stdio integration, tool calls, timeouts and cleanup.
- [ ] Expand command allowlisting and audit records.
- [x] Test MCP timeout shutdown, stale-connection rejection, and fresh-manager reconnection.

## Stage 4 — Reliability and security: complete (documented platform limitations remain)
- [x] Bounded retry for transient provider HTTP/network failures.
- [x] Provider request timeout configuration.
- [x] Tests for retry success, permanent errors and exhausted retries.
- [x] CI syntax checks and regression tests.
- [x] Add MCP timeout recovery and mocked full coding-task regression tests.
- [x] Add adversarial fixtures for untrusted workspace instructions, symlink path escape attempts, and sensitive-file read/search protections.
- [x] Add hostile MCP tool-description and tool-result prompt-injection fixtures; label MCP metadata/results as untrusted and verify mocked agent requests preserve the trust boundary.
- [x] Bound MCP tool descriptions, input schemas, text results, and structured results; test oversized payload rejection/truncation.
- [x] Reject malformed provider SSE JSON, invalid tool-input shapes, incomplete blocks, and interrupted streams before any partial tool call can execute.
- [x] Add provider stream interruption, malformed-event, invalid tool-input, reader-disconnect, and complete tool-call regression tests.
- [x] Preserve caller cancellation signals, stop before fetch when already cancelled, abort in-flight fetches on cancellation, and never retry user cancellation.
- [x] Verify provider request timeouts still retry within the configured bound and end with a timeout-specific error.
- [x] Verify MCP initialization timeout closes the unresponsive server and exposes no tools; retain MCP tool-call timeout cleanup and reconnection coverage.
- [x] Add remaining provider/MCP timeout edge-case regression tests.
- [x] Add atomic session persistence, restrictive file permissions, workspace-bound session validation, and quarantine of corrupt or mismatched session files.
- [x] Test session save/restore, corrupt-file preservation, workspace mismatch recovery, invalid-message rejection, oversized-file quarantine, and message-count limits.
- [x] Test concurrent session saves, orphaned temporary writes, damaged session directories, session-file symlinks, and symlinked parent directories.
- [x] Verify six independent processes can concurrently replace one session without torn JSON snapshots or leftover temporary files; the documented conflict policy is atomic last-writer-wins (not message merging).
- [x] Kill a session writer during temporary-file creation and verify the previous committed conversation remains readable.
- [x] Sync the session file before rename and sync its parent directory after rename so file contents and the replacement directory entry are flushed where the platform supports directory fsync; unsupported Windows directory-sync errors are handled explicitly.
- [x] Require approval before reading sensitive workspace files and exclude those files from text search; verify denied reads do not leak file contents into the model transcript.
- [x] Add production dependency audit and complete dependency-tree verification to CI; latest audit reported zero vulnerabilities and dependency-tree verification passed.
- [x] Review sensitive-file creation, atomic overwrite collisions, permission preservation, dependency advisories, concurrent writers, and interrupted writes; add regression coverage for the confirmed write-path defects.
- [x] Re-run clean-install, dependency-tree, syntax, full runtime tests, and repository unit tests after the hardening changes.
- [x] Document residual limits: portable Node path checks cannot eliminate every hostile-local-process TOCTOU race; directory fsync support varies by platform; concurrent whole-session writes are last-writer-wins, not merged.

## Stage 6 — Full coding subagents: in progress

- [x] 6.1 Worker lifecycle foundation: task IDs, research/coding/testing/security roles, independent JSON contexts, queued/running/terminal status, list/get/wait/cancel, bounded concurrency, and failure capture.
- [x] 6.2 Workspace isolation: separate Git worktrees and task-specific branches outside the source repository; safe cleanup refuses dirty worktrees unless discard is explicitly requested.
- [x] 6.3 Delegation: main agent exposes scoped worker delegate/get/list/wait/cancel tools, creates isolated task contexts, routes results to orchestrator review, and gives coding tasks dedicated worktrees.
- [x] 6.4 CLI controls: `/workers` list, inspect, wait/monitor, process termination on cancellation; bounded result previews and no context disclosure.
- [x] 6.5.1 Separate child processes and task-specific Git worktrees for all built-in worker roles.
- [x] 6.5.2 Child-side role capability checks; research/testing/security are read-only and coding is workspace-write only.
- [x] 6.5.3 Allowlisted child environment, secret-like prompt/context rejection, sensitive-file path blocking, and no worker stdout/stderr forwarding.
- [x] 6.5.4 Hard execution timeout, parent cancellation with process termination, unexpected-exit/crash handling, and bounded IPC.
- [x] 6.5.5 Tests for concurrent process workers, separate worktrees, secret boundaries, path traversal, sensitive files, and malicious prompt text.
- [x] 6.5.6 CLI connected to the bounded process runtime with start/list/inspect/wait/cancel controls.
- [x] 6.6.1 Parent-side provider broker retains the selected provider key outside child processes and fixes the endpoint/model in trusted parent configuration.
- [x] 6.6.2 Child workers request model responses through bounded, request-ID-correlated IPC; no provider credentials are included in the child environment or payload.
- [x] 6.6.3 Validate role, messages, prompt length, token caps, per-worker call count, HTTPS endpoint, timeout, cancellation and bounded response shape.
- [x] 6.6.4 Reject secret-like request/response content and never forward child stdout/stderr.
- [x] 6.6.5 Expose one-shot `model_call` through the worker CLI and cover the broker/IPC boundary with mocked tests.
- [x] 6.6.6 Bounded autonomous worker loop: multi-turn model reasoning, child-side role-checked list/read/write tools, untrusted tool-result feedback, strict JSON protocol, eight-turn/twelve-tool limits, cancellation/timeout handling, and mocked adversarial tests; no live provider request.

Stage 6.3 added main-agent delegation. Stage 6.5 connects the CLI and delegation adapter to bounded child-process workers with isolated Git worktrees. Stage 6.6 adds a parent-side provider broker and a bounded multi-turn model/tool-use loop without exposing credentials to workers. The loop remains restricted to the built-in workspace tools and requires review before integration. See `docs/SUBAGENTS.md`. Wekoya Bridge is the default provider backend; GonkaRouter remains optional.

## Stage 5 — Usability and packaging: complete
- [x] Interactive and one-shot CLI.
- [x] Phone-readable README, setup commands and session controls.
- [x] Verify clean dependency installation with `npm ci --ignore-scripts` in CI and run syntax checks.
- [x] Decide the v1 interface: retain the local CLI; defer a hosted browser interface because hosting, authentication, maintenance, and deployment are outside the $0/no-deployment release.
- [x] Add validated settings import/export for the allowlisted non-secret runtime preferences; exclude API keys, enforce HTTPS and value bounds, cap files at 64 KB, reject symlinks, use owner-only file permissions, and require interactive confirmation before import or replacement.

## Definition of a usable first release
The MVP is ready when clean setup succeeds, the mocked and security regression suites pass, the runtime completes a real user-approved task against the configured provider, and the limitations are clearly documented. Clean setup and mocked end-to-end coding-task checks now pass; live provider verification remains pending explicit user approval. A hosted UI, unrestricted computer use, automatic external actions, and deployment are not part of this release unless separately approved.

## Non-goals unless explicitly approved
- Unrestricted computer use.
- Automatic push, merge, deployment, publishing, or external messaging.
- Storing API keys in source code or logs.
- Copying restricted code from reference repositories.
- Paid services or billing activation.
