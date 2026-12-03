# Development roadmap

## Stage 0 — Knowledge base and provenance
- [x] Create a private repository.
- [x] Register the four reference projects.
- [x] Compare their stated purpose and limitations.
- [x] Document architecture concepts and safety boundaries.
- [ ] Inspect selected source files and record commit-pinned evidence before drawing deeper implementation conclusions.

## Stage 1 — Provider connection
- [x] Add environment-based provider configuration.
- [x] Add model-list command.
- [x] Add one-prompt chat smoke test.
- [x] Add unit tests and CI.
- [ ] Owner adds GonkaRouter secrets in GitHub.
- [ ] Verify exact DeepSeek model ID using the live model list.
- [ ] Run a low-cost, non-sensitive live prompt and record the result.

## Stage 2 — Agent core (not started)
- [ ] Define strict message and tool-call data models.
- [ ] Implement bounded orchestration loop with cancellation and token/step budgets.
- [ ] Add structured tool schema validation.
- [ ] Add permission decision engine.
- [ ] Add safe session persistence without secrets.
- [ ] Add deterministic tests with a mocked provider.

## Stage 3 — Safe tools (not started)
- [ ] Read-only project file listing and reading in a fixed workspace.
- [ ] Search tool with path restrictions.
- [ ] Diff-based file editing with approval.
- [ ] Sandboxed command runner with a narrow allowlist.
- [ ] Tool output validation and audit log.

## Stage 4 — Quality and reliability (not started)
- [ ] Retry only transient errors with bounded backoff.
- [ ] Add provider timeout and rate-limit handling.
- [ ] Add test fixtures for malformed model output and malicious prompt injection.
- [ ] Add end-to-end tests with a mock provider.
- [ ] Measure token use and request cost.

## Stage 5 — User interface and packaging (not started)
- [ ] Phone-friendly setup guide.
- [ ] Simple CLI interface.
- [ ] Optional web UI only if it materially improves usability.
- [ ] Export/import of non-secret project settings.

## Non-goals until explicitly approved
- Unrestricted computer use.
- Automatic commits, merges, deployments, publishing, or external messaging.
- Storing API keys in the repository.
- Copying restricted code from the reference repositories.
