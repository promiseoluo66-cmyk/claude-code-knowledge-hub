# Agent Assembly Map

This document records what was inspected in the four pinned reference repositories and what is implemented in the working branch. It distinguishes reference research from integrated code.

## Source strategy

The four repositories are preserved separately in the reference bundle. Their runnable trees overlap heavily, and their licensing/restoration notices do not establish unrestricted redistribution rights. No source tree from those repositories has been copied into the executable runtime. The current runtime is an independent implementation informed by architectural study.

## Executable runtime

The independent implementation lives in `runtime/`.

- `src/agent.mjs`: multi-turn agent loop using Wekoya Bridge's OpenAI-compatible Chat Completions API, including streamed text and tool-call events.
- `src/provider-broker.mjs`: parent-only Wekoya inference broker for isolated child workers.
- `src/tools.mjs`: workspace listing, file search/read/create/edit, guarded patch editing, Git inspection, project memory, and skill tools.
- `src/permissions.mjs`: interactive approvals and blocked high-risk operations.
- `src/mcp.mjs`: local MCP stdio integration with approval before server startup and each tool call.
- `src/cli.mjs`: interactive and one-shot CLI, persistent sessions, context controls, and worker commands.
- `src/context.mjs`: provider-independent token estimation and explicit Wekoya-assisted compaction.
- `src/worker-*.mjs`: bounded worker lifecycle, isolated processes/worktrees, role permissions, and request brokering.

## Sole model provider: Wekoya Bridge

The runtime and worker broker use the same Wekoya Bridge Chat Completions API.

- Base URL: `https://wekoya-api.wekoya.tech/v1`
- Endpoint: `POST /chat/completions`
- Authentication: `Authorization: Bearer <WEKOYA_API_KEY>`
- Default model: `deepseek-v4-flash`
- Request format: OpenAI Chat Completions JSON, with streaming enabled for the main agent and disabled for worker broker calls.
- Response text: `choices[0].message.content`; tool calls are normalized from `choices[0].message.tool_calls`.

The parent process retains the provider credential. Child workers cannot select a provider, endpoint, model, or authentication header and never receive the key. Non-streaming worker calls are capped at the documented 25-second maximum. Live requests are not part of automated tests.

## Verification discipline

Mocked tests cover endpoint construction, Bearer authentication, model selection, response normalization, malformed responses, timeout limits, cancellation, credential isolation, streaming interruption, and tool-call validation. These tests do not prove that an account key works, that a model is available to the account, or that the account has a free balance.

## Remaining product work

- Expand command allowlisting and audit records.
- Improve context selection and recovery from unusual provider/tool sequences.
- Add remote MCP transports and OAuth only after a separate security review.
- Expand skill discovery and validation.
- Improve interruption/cancellation observability and product-level acceptance testing.
- Build a richer user interface and installer/update flow after the runtime is stable.
