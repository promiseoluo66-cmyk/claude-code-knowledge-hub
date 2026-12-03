# CLI coding-agent architecture

This document is an independent design guide. It describes common agent-system responsibilities, not a claim that the four reference repositories implement them identically.

## Main request lifecycle

1. **CLI / user interface** receives a task and displays progress.
2. **Session manager** loads conversation state, project context, and cancellation state.
3. **Context builder** assembles system rules, relevant files, prior tool results, and the current request.
4. **Model provider** sends a structured request to the selected model.
5. **Orchestrator** interprets the model response. A normal text answer is shown; a proposed tool call is validated before execution.
6. **Permission gate** checks the action, scope, risk, and whether explicit approval is required.
7. **Tool runner** executes one allowed action in a constrained environment.
8. **Result validator** checks exit status, output shape, changed files, and expected side effects.
9. **Loop controller** decides whether to continue, ask the user, retry safely, or finish.
10. **Audit log** records non-secret actions and outcomes.

## Core modules

| Module | Responsibility | Must not do |
|---|---|---|
| Provider | Model API transport and response normalization | Execute tools |
| Orchestrator | Manage model/tool loop and stopping rules | Bypass permissions |
| Tool registry | Describe available tools and schemas | Grant permission by itself |
| Permission engine | Allow, deny, or request approval | Trust model claims blindly |
| Tool runner | Execute a validated tool call | Run arbitrary model text |
| Context manager | Select relevant context and token budget | Leak unrelated secrets |
| Session store | Persist user-approved state | Store API keys in transcripts |
| Verifier | Test outcomes and inspect diffs | Declare success without evidence |
| Logger | Record safe audit metadata | Log credentials or sensitive payloads |

## Tool-call lifecycle

```text
User task
  -> Context assembly
  -> Model response
  -> Is it a tool call?
       no -> show answer
       yes
        -> schema validation
        -> permission/risk check
        -> approval required?
             yes -> ask user and wait
             no  -> execute in sandbox
        -> validate result
        -> append safe result to context
        -> continue or stop
```

## Design principles

- **Model is not the authority:** model output is a proposal, not permission.
- **Least privilege:** expose the smallest possible tool set and path scope.
- **Human approval:** required for deletion, publishing, sending messages, purchases, deployments, merges, and other consequential external actions.
- **Bounded loops:** cap steps, retries, time, output size, and tool budgets.
- **Structured contracts:** validate tool arguments against strict schemas.
- **Reproducibility:** log model ID, prompt/version identifiers, tool names, and test outcomes without secrets.
- **Graceful failure:** distinguish provider failure, invalid tool call, denied permission, timeout, and verification failure.
- **No silent stubs:** every stub/fallback must be visibly labeled and tested.

## Suggested initial implementation boundary

Start with a provider client that can:
- read a key from an environment variable;
- list available models;
- send one user prompt to one selected model;
- handle API errors without exposing the key;
- return plain text and basic usage metadata.

Do not add shell, browser, or file-write tools until the provider client is tested and a permission model exists.
