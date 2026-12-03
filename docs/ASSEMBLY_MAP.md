# Agent Assembly Map

This document records what was inspected in the four pinned reference repositories and what is actually implemented in the working branch. It distinguishes reference research from code that has been integrated.

## Source strategy

The four repositories are preserved separately in the reference bundle. The three runnable restored trees overlap heavily: `src/query.ts`, `src/tools.ts`, `src/Task.ts`, and `src/context.ts` were byte-identical in the inspected snapshots. Combining all three wholesale would duplicate the runtime and introduce conflicting restoration shims.

No source tree from those repositories has been copied into the executable runtime. Their licensing and restoration notices are not sufficiently clear to treat them as freely redistributable. The current runtime is an independent implementation informed by the inspected architecture. This avoids silently incorporating code with uncertain reuse terms.

## What the references contributed

| Reference | Useful material | Current use |
|---|---|---|
| JrCx7scC/claude-code-source | Broad restored CLI/runtime tree, tools, sessions, MCP and command systems | Architecture comparison and completeness checklist. Its README points to Anthropic distribution terms. |
| T-Lab-CUHKSZ/claude-code | Build reconstruction, memory directory, config UI and extension documentation | Build and memory-system research. Its README labels the project research-only. |
| oboard/claude-code-rev | Restored agent loop, provider configuration, tool orchestration and permission layers | Architecture comparison only. Its README warns about compatibility shims and degraded fallbacks; no code was vendored. |
| sanbuphy/learn-coding-agent | Agent loop, permissions, compaction, MCP, skills, memory and sub-agent explanations | Documentation and review checklist only; not a runnable application. |

## Executable runtime now in this branch

The independent implementation lives in `runtime/`.

- `src/agent.mjs`: multi-turn agent loop using GonkaRouter's Anthropic-compatible Messages API, streaming text and tool-use events.
- `src/tools.mjs`: workspace listing, file search/read/create/edit, approval-gated single-file unified patch editing with exact context and line-number checks, guarded overwrites, Git status/diff, project memory and skill tools.
- `src/permissions.mjs`: interactive approvals and blocked high-risk operations.
- `src/mcp.mjs`: official MCP TypeScript client integration for local stdio servers, with approval before server startup and each tool call.
- `src/cli.mjs`: interactive and one-shot CLI, persistent per-workspace sessions, `/clear`, `/context` and explicit `/compact`.
- `src/context.mjs`: provider-independent approximate token estimation, context budget reporting, and model-assisted compaction that retains recent turns. Compaction is only initiated by the user; over-budget sessions are blocked before a model call.
- `test/runtime.test.mjs`: regression tests for the agent loop, streaming, workspace boundaries, approvals, memory, skills and MCP.

## GonkaRouter / DeepSeek

The current runtime uses the native Anthropic-compatible Messages API, not the earlier OpenAI Chat Completions prototype.

- Base URL: `https://api.gonkarouter.io` (no `/v1` suffix in the configured base URL).
- Messages endpoint: `/v1/messages`.
- API key environment variable: `GONKA_API_KEY`.
- Model: `deepseek-ai/DeepSeek-V4-Flash-0731`.
- Streaming requests are enabled; JSON responses are also handled as a fallback.

Example configuration: `config/gonka-provider.example.json`.

A live request with the user's real Gonka key has not been made. No balance or paid API request has been used for these tests.

## Verification evidence

- Node.js syntax checks include the agent, MCP, tools, permissions and CLI modules.
- `npm ci` installs the pinned MCP SDK from the committed lockfile.
- Runtime CI passes 25 tests, including context estimation, mocked explicit compaction, and a provider-call budget guard. No live Gonka request was made; the compaction provider request was tested with a mocked response.
- The MCP integration test starts a local stdio server, discovers its tool, approves the tool call and verifies the returned result.
- Provider and streaming behavior are tested with mocked HTTP responses; this does not replace a live Gonka smoke test.
- Existing Python provider utility tests also pass.

## Remaining product work

- Richer file operations, including multi-file patch application and more advanced patch formats.
- Further context handling refinements, such as smarter context windows and robust handling of unusual provider/tool message sequences.
- Remote MCP transports and OAuth.
- More complete skill discovery, validation and management.
- Broader Git workflows such as branch management and carefully gated remote operations.
- Better error recovery, interruption/cancellation and observability.
- A richer user interface, installer/update flow and product-level acceptance testing.
- Live Gonka validation after the user confirms the account's free allowance and authorizes the request.

## Important distinction

The 83 MB ZIP is a complete reference snapshot containing four separate repositories and their Git metadata. It is not a merged executable application. The executable runtime is the independent code in `runtime/`.
