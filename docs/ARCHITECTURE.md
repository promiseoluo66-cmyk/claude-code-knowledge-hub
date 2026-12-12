# CLI coding-agent architecture

This document describes the current independent runtime and the boundaries that must remain explicit. It does not claim that the four reference repositories implement these responsibilities identically.

## Main request lifecycle

1. **CLI / user interface** receives a task and displays progress.
2. **Session manager** loads conversation state, project context, and cancellation state.
3. **Context builder** assembles system rules, relevant files, prior tool results, and the current request.
4. **Model provider** sends a structured request to Wekoya Bridge.
5. **Orchestrator** interprets the model response. A normal text answer is shown; a proposed tool call is validated before execution.
6. **Permission gate** checks the action, scope, risk, and whether explicit approval is required.
7. **Tool runner** executes an allowed action using application-level permission checks and workspace/path restrictions.
8. **Result validator** checks exit status, output shape, changed files, and expected side effects.
9. **Loop controller** decides whether to continue, ask the user, retry safely, or finish.
10. **Audit records** should capture non-secret actions and outcomes.

**Important isolation limitation:** the current runtime does not provide an operating-system sandbox. Child workers run as separate Node.js processes with filtered environments, bounded IPC, role checks, and assigned Git worktrees, but they retain the operating-system privileges of the parent account. Application-level controls must not be described as an OS security boundary.

## Core modules

| Module | Responsibility | Must not do |
|---|---|---|
| Provider | Model API transport and response normalization | Execute tools |
| Orchestrator | Manage model/tool loop and stopping rules | Bypass permissions |
| Tool registry | Describe tools and schemas | Grant permission by itself |
| Permission engine | Allow, deny, or request approval | Trust model claims blindly |
| Tool runner | Execute a validated tool call | Run arbitrary model text |
| Context manager | Select relevant context and token budget | Leak unrelated secrets |
| Session store | Persist conversation state | Store API keys in transcripts |
| Verifier | Test outcomes and inspect diffs | Declare success without evidence |
| Audit records | Record safe action metadata | Log credentials or sensitive payloads |

## Tool-call lifecycle

```text
User task
  -> Context assembly
  -> Model response
  -> Is it a tool call?
       no -> show answer
       yes
        -> schema validation
        -> application permission and path checks
        -> approval required?
             yes -> ask the user and wait
             no  -> execute within the application's current restrictions
        -> validate result
        -> append safe result to context
        -> continue or stop
```

This flow is not an OS sandbox. A future hosted or mobile product will need a separately designed isolation boundary appropriate to its deployment environment.

## Design principles

- **Model is not the authority:** model output is a proposal, not permission.
- **Least privilege:** expose the smallest possible tool set and path scope.
- **Human approval:** required for destructive operations and consequential external actions.
- **Bounded loops:** cap steps, retries, time, output size, and tool budgets.
- **Structured contracts:** validate tool arguments against strict schemas.
- **Reproducibility:** record model ID, prompt/version identifiers, tool names, and test outcomes without secrets.
- **Graceful failure:** distinguish provider failure, invalid tool call, denied permission, timeout, and verification failure.
- **No silent stubs:** every stub/fallback must be visibly labelled and tested.
- **Honest isolation claims:** a child process or Git worktree is not equivalent to an OS sandbox.

## Current implementation boundary

The existing runtime already includes a provider client, multi-turn agent loop, workspace file tools, approval-gated executable runner, sessions, MCP stdio integration, and bounded worker processes. Phase 1 is focused on auditing and stabilising those existing components.

Do not expand the tool surface or add browser/computer control, unrestricted shell execution, unrestricted filesystem access, automatic integration of worker changes, or external side effects until the design, permissions, threat model, and regression tests have been reviewed and explicitly approved.
