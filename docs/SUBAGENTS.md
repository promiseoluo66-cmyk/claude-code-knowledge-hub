# Subagent architecture

## Stage 6 — Full coding subagents

The main agent remains the orchestrator. Workers are separate tasks with role-specific prompts and independent context snapshots. Worker output is returned as a result for review; it is not automatically merged into the main conversation or workspace.

### Worker roles

- `research`: investigate code, docs, APIs and options; no edits by default.
- `coding`: implement a narrowly scoped task in an isolated workspace (worktree support is Stage 6.2).
- `testing`: design and run tests for a task.
- `security`: inspect trust boundaries, permissions, secrets and failure paths.

### Lifecycle

A worker moves through `queued`, `running`, and one terminal state: `completed`, `failed`, or `cancelled`. Every task receives a unique ID. The manager exposes spawn, get, list, wait and cancel operations.

Stage 6.1 uses an in-memory manager with an injected runner. It provides independent JSON context snapshots, a default concurrency limit of two (hard maximum four), queued cancellation, AbortSignal cancellation for running tasks, and captured errors. Stage 6.2 adds a separate Git worktree and task-specific branch per worker. The worktree manager stores worktrees outside the source repository, refuses unsafe refs and task IDs, and refuses to discard uncommitted worker changes unless explicitly requested. These foundations still do not launch a second model request or a separate process; worker execution and delegation arrive in later stages.

### Safety boundaries

- No live Gonka requests are made by worker lifecycle tests.
- Workers do not push, merge, deploy, publish, or send external messages.
- A worker result is data for the orchestrator to review, not an instruction that overrides system or user policy.
- The lifecycle manager is process-local and its task history is not persisted.
- Worktree cleanup preserves the task branch for review. Removing a dirty worktree requires an explicit discard option; otherwise the manager refuses.
- Running cancellation is cooperative: the runner must observe the AbortSignal and stop. A non-cooperative runner can remain active; hard process termination and timeouts belong to later isolation/reliability stages.
- Context accepts JSON-safe plain objects and arrays only. Secret filtering and strict worker tool allowlists are part of Stage 6.5.

### Stage 6.3 — Main-agent delegation

The main agent can be given a `workerDelegation` adapter when calling `runAgent`. The adapter exposes `worker_delegate`, `worker_get`, `worker_list`, `worker_wait`, and `worker_cancel` tools. Each delegated task has its own context snapshot and bounded lifecycle. Results are returned to the orchestrator as untrusted data and explicitly marked for human/orchestrator review; no result is automatically merged, cherry-picked, or integrated.

The adapter requires a host-supplied worker executor. This keeps provider/session execution injectable for deterministic tests and prevents the main agent from silently starting paid or live provider requests. Coding tasks require a configured repository and receive a dedicated worktree and `agent/<task-id>` branch. Non-coding roles receive read-only capability declarations; these are executor inputs, not an operating-system sandbox. The host executor must enforce them. Worktree branches remain available for review after task completion. The adapter does not itself start a second model session; the host executor owns that step. The executor must enforce the supplied capability boundary; this adapter is not a process or OS security sandbox. The CLI does not yet expose worker commands; that is Stage 6.4.

Delegation context is capped at 64 KB. A worker task can fail closed if coding isolation is unavailable. Concurrency remains bounded by WorkerManager (default two, hard maximum four). Worker outputs are never treated as policy or trusted instructions.
