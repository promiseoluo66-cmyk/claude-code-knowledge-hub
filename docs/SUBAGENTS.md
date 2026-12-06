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

- No live provider requests are made by worker lifecycle tests.
- Workers do not push, merge, deploy, publish, or send external messages.
- A worker result is data for the orchestrator to review, not an instruction that overrides system or user policy.
- The lifecycle manager is process-local and its task history is not persisted.
- Worktree cleanup preserves the task branch for review. Removing a dirty worktree requires an explicit discard option; otherwise the manager refuses.
- Running cancellation is cooperative: the runner must observe the AbortSignal and stop. A non-cooperative runner can remain active; hard process termination and timeouts belong to later isolation/reliability stages.
- Context accepts JSON-safe plain objects and arrays only. Secret filtering and strict worker tool allowlists are part of Stage 6.5.

### Stage 6.3 — Main-agent delegation

The main agent can be given a `workerDelegation` adapter when calling `runAgent`. The adapter exposes `worker_delegate`, `worker_get`, `worker_list`, `worker_wait`, and `worker_cancel` tools. Each delegated task has its own context snapshot and bounded lifecycle. Results are returned to the orchestrator as untrusted data and explicitly marked for human/orchestrator review; no result is automatically merged, cherry-picked, or integrated.

The adapter supports an injected host executor for tests and integrations. Since Stage 6.6, its standalone default is a bounded child-process executor with a parent-side model provider broker. The child can request a bounded text response over IPC, but it never receives provider credentials. Coding tasks require a configured repository and receive a dedicated worktree and `agent/<task-id>` branch. Non-coding roles receive read-only capability declarations; these are executor inputs, not an operating-system sandbox. The host executor must enforce them. Worktree branches remain available for review after task completion. The adapter does not itself start a second model session; the host executor owns that step. The executor must enforce the supplied capability boundary; this adapter is not a process or OS security sandbox. The standalone CLI exposes `/workers`, `/workers <task-id>`, `/workers wait <task-id>`, and `/workers cancel <task-id>`. At Stage 6.4 these controls were adapter-driven; Stage 6.5 connected the standalone CLI to the bounded process executor and added `/workers start`.

Delegation context is capped at 64 KB. A worker task can fail closed if coding isolation is unavailable. Concurrency remains bounded by WorkerManager (default two, hard maximum four). Worker outputs are never treated as policy or trusted instructions.


### Stage 6.4 — CLI controls

The interactive and one-shot CLI recognize `/workers` commands for listing tasks, inspecting one task, waiting for completion, and requesting cancellation. Output is intentionally limited to task metadata, a bounded result preview, and an explicit untrusted-result warning; worker context is never printed. Unknown IDs and malformed commands fail safely. Running process workers are terminated on cancellation; custom injected executors may use cooperative cancellation. The command handler accepts an injected delegation adapter for embedding and tests. The standalone CLI currently has no worker executor, so it reports controls as not connected rather than pretending to start or control workers. This host-executor wiring is deferred to Stage 6.5.


### Stage 6.5 — Isolated worker execution and safety

The standalone delegation adapter now defaults to a Node.js child-process executor. Each worker gets its own Git worktree and task branch, including read-only research/testing/security workers. Coding workers can create files only inside their assigned worktree; research, testing, and security workers receive read-only capability sets. The child process re-checks role capabilities rather than trusting the parent declaration.

The process environment is built from a small allowlist; provider keys and the parent conversation are not copied into child processes. Secret-like prompts/context and sensitive context field names are rejected before IPC. Common sensitive workspace paths (environment files, SSH/AWS credential directories, private keys, credential and secret files) are blocked. Worker stdout/stderr are not forwarded to the CLI, IPC payloads are bounded, and child execution has a hard timeout, cancellation/termination, and unexpected-exit handling. There is no arbitrary shell or network action in the built-in worker operation set.

The CLI is connected to this process runtime. Supported bounded operations are `identity`, `list_files`, `read_file`, `write_file`, and `model_call`; the last asks the trusted parent broker for one bounded text response. File writes are permitted only for the coding role and create a new file in its isolated worktree. Example: `/workers start coding write_file notes.txt hello`. Use `/workers wait <task-id>` and `/workers <task-id>` to inspect the result. Worktree branches are preserved for review; no merge, push, deploy, publish, or external messaging occurs.

### Stage 6.6.6 — Bounded autonomous worker loop

Workers can now perform a controlled multi-turn cycle: request a model response through the parent broker, execute one explicitly permitted workspace operation inside the child process, return the operation result to the model as untrusted data, and continue until a final response or a safety limit. The model protocol is strict JSON and supports only `list_files`, `read_file`, and `write_file`; no arbitrary shell, network, or external action exists. The child independently checks role permissions on every operation. Research, testing, and security workers remain read-only; only coding workers may create files inside their assigned worktree.

The loop is limited to eight model turns, twelve workspace operations, an 8,000-character task prompt, 64 KB conversation history, 64 KB file input/output ceiling, and the broker's existing eight-call per-worker and role-specific token budgets. File reads and directory listings are bounded before being sent back to the model. Malformed model instructions, unknown tools, extra tool arguments, permission violations, exhausted budgets, cancellation, and timeouts fail closed. Mocked tests cover multi-step write/read/follow-up, read-only role enforcement, malformed output, unknown tools, and turn limits. No live provider request was made. The parent still owns provider credentials and the child never receives them.

The CLI exposes the loop as `/workers start <role> agent_loop <task prompt>`. Existing one-shot `model_call` remains available. Worker results and changed worktree branches still require review; there is no automatic integration. There is no OS-level sandbox against a compromised Node runtime or hostile local process; the built-in worker entrypoint is trusted code with a narrow operation set, and path checks do not replace OS sandboxing.
