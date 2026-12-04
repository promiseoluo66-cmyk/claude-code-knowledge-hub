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
