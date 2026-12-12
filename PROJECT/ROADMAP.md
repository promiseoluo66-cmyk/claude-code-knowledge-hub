# Completion Roadmap

This is the ordered plan from the current runtime foundation to a usable standalone coding-agent app. Work in order. Do not skip verification gates or mark a stage complete without evidence.

Status labels:
- **DONE** — implemented and supported by current repository evidence.
- **IN PROGRESS / REVIEW** — implementation exists but needs deeper review or testing.
- **NOT STARTED** — not implemented yet.
- **OWNER APPROVAL REQUIRED** — do not perform until the owner explicitly approves.

## Phase 0 — Keep the project organised
**Status: DONE**

- [x] Keep development on `assembly/phase-1-integration`.
- [x] Keep `main` separate and untouched.
- [x] Maintain architecture, roadmap, source register, and safety documentation.
- [x] Make Wekoya Bridge the sole provider; no Gonka fallback or reintroduction.
- [x] Keep API credentials out of source, logs, prompts, and child workers.

**Exit check:** branch and provider decisions remain consistent across code, tests, and docs.

## Phase 1 — Reconcile and stabilise the runtime
**Status: DONE — 2026-12-12**

1. [x] Inspect all 16 runtime source modules and map the runtime to its tests and docs.
2. [x] Scan runtime source for TODO/FIXME/XXX/stub markers; none were found.
3. [x] Verify clean hosted setup on Node.js 22.23.5 using `npm ci`.
4. [x] Run syntax checks, the full test suite, and dependency/security audit.
5. [x] Fix the command-approval display ambiguity with a regression test.
6. [x] Review session recovery, cancellation, timeout handling, MCP cleanup, and safe failure paths through source and regression tests.
7. [x] Reconcile `AGENTS.md` and `docs/ARCHITECTURE.md`; record the audit in `PROJECT/PHASE1_AUDIT.md`.

**Verification evidence:** GitHub Actions run `49009658511` passed with 134 tests, 0 failures, 0 skipped. Run `49009658468` passed clean dependency installation, dependency-tree verification, and production dependency audit (0 vulnerabilities). Syntax checks passed in both runs.

**Exit gate:** PASSED. Phase 1 is complete. Known residual risks and unapproved live-provider/public-metadata actions are documented in the audit.

## Phase 2 — Finish core coding-agent behaviour
**Status: IMPLEMENTED; ACCEPTANCE TESTING REMAINS**

1. Test task understanding and planning on representative sample repositories.
2. Verify the agent reads relevant files before editing.
3. Verify edits are scoped to the selected workspace and never silently overwrite files.
4. Verify tool arguments are schema-checked and model text cannot bypass permissions.
5. Verify the agent checks its own changes and reports actual test results.
6. Test interrupted tasks, malformed model output, tool errors, and recovery.
7. Add acceptance tests for multi-file tasks and tasks where the correct action is to ask the user.

**Exit gate:** repeatable end-to-end coding tasks pass with safe, reviewable diffs.

## Phase 3 — Worker / subagent integration
**Status: IMPLEMENTED; INTEGRATION REVIEW REMAINS**

1. Review parent-to-worker task contracts and worker result formats.
2. Test worker creation, task completion, failure, cancellation, and timeout.
3. Verify workers only see their assigned worktree and role-allowed tools.
4. Verify workers cannot read provider credentials or widen their permissions.
5. Test conflicting edits and multiple workers touching related files.
6. Verify the parent reviews diffs and test results before any integration.
7. Keep worker integration manual and approval-gated; no automatic merge or push.

**Exit gate:** workers are predictable, isolated, cancellable, and their outputs are reviewed before use.

## Phase 4 — Security and reliability hardening
**Status: IN PROGRESS**

1. Expand command allowlisting using explicit, tested rules.
2. Improve non-secret audit records for tool decisions and outcomes.
3. Review path traversal, symlink handling, filesystem race conditions, and sensitive-file protection.
4. Review prompt-injection boundaries for repository files, MCP responses, and model outputs.
5. Review MCP server trust, startup approvals, tool approvals, timeouts, and cleanup.
6. Review session and project-memory privacy, permissions, and recovery.
7. Test resource limits: model turns, tool calls, file sizes, output sizes, timeouts, and retries.
8. Document platform-specific limits and residual risks.

**Exit gate:** no unresolved critical/high security issue; all safeguards have tests and clear user-facing explanations.

## Phase 5 — Wekoya provider verification
**Status: MOCKED INTEGRATION DONE; LIVE VERIFICATION NOT DONE**

1. Keep Wekoya as the only provider and DeepSeek selected through Wekoya Bridge.
2. Check public model availability and pricing before any live request.
3. Check that the owner's key is stored privately in the trusted parent environment; never ask the owner to paste it into chat or commit it.
4. Confirm whether a live request could incur a charge.
5. Obtain explicit owner approval for one small, non-sensitive test prompt.
6. If approval is not given, leave live verification marked pending and continue with mocked tests.

**OWNER APPROVAL REQUIRED:** no live API call, top-up, billing activation, or paid use without explicit permission.

**Exit gate:** a user-approved live request succeeds and its model/usage outcome is recorded without exposing secrets, OR the product clearly remains in mock-only mode.

## Phase 6 — Android-first app design
**Status: NOT STARTED**

1. Define the app's main screens: project picker, chat/task view, plan, file changes, approvals, test results, settings, and session history.
2. Decide how the app communicates with the runtime securely.
3. Compare local-on-device, user-controlled remote host, and other viable architectures.
4. Reject any approach that requires the user's Android phone to stay awake as a server.
5. Check free-tier limits and security implications for every hosting or backend option.
6. Design the interface for a beginner: plain explanations, clear progress, visible file changes, and approval prompts.
7. Create a clickable prototype and review it before implementation.

**Exit gate:** approved architecture and prototype that respect Android-only use and the $0 target.

## Phase 7 — Build the standalone app and connect it
**Status: NOT STARTED**

1. Choose the app technology only after the Phase 6 architecture decision.
2. Build sign-in or secure owner access only if required by the selected architecture.
3. Connect the app to the agent runtime using authenticated, encrypted communication.
4. Add project/session management, task planning, approvals, diff review, and test-result screens.
5. Ensure secrets remain server-side and never appear in app logs or client storage.
6. Add clear disconnected, provider-error, timeout, and recovery states.
7. Test on Android screen sizes and unreliable mobile networks.

**Exit gate:** the app can securely start, monitor, approve, cancel, and review a coding task from Android.

## Phase 8 — Full acceptance testing
**Status: NOT STARTED**

1. Test a small task, a multi-file task, a failed task, and a task requiring user approval.
2. Test worker-assisted tasks and parent review.
3. Test cancellation and recovery after network loss or app closure.
4. Verify no secret leakage in app, runtime, worker, or CI logs.
5. Verify no action is pushed, merged, deployed, published, or sent without approval.
6. Check installation, upgrade, backup/recovery, and uninstall behaviour.
7. Record test evidence and fix all release-blocking defects.

**Exit gate:** all critical acceptance tests pass and limitations are documented.

## Phase 9 — Release decision
**Status: NOT STARTED**

1. Review licence/provenance obligations and third-party dependencies.
2. Review privacy, security, cost, and operational responsibilities.
3. Confirm the free operating model is genuinely viable; do not assume API usage or hosting is free.
4. Prepare user documentation and a recovery guide.
5. Ask the owner before any public release, deployment, paid service, or production credential use.
6. Create a release candidate and verify it independently.

**Exit gate:** owner approves release; no deployment or publication happens automatically.

## Working rules for every phase

- Inspect current code and docs before changing anything.
- Use the existing implementation; do not create duplicate features.
- Add or update tests for every behaviour change.
- Run relevant checks after each change and the full suite before a phase is closed.
- Report exact evidence, not guesses.
- Keep secrets out of code and logs.
- Never spend money or API credits without explicit approval.
- Never deploy, publish, push, merge, or send external messages without explicit approval.
- Update this roadmap and `CURRENT_STATUS.md` whenever project status changes.

## What "finished" means

The project is finished only when the standalone app works reliably from Android, can safely complete real coding tasks through the runtime, passes its acceptance/security checks, has clear setup and recovery instructions, and has an owner-approved operating/release plan. The current CLI runtime alone is not the final product.
