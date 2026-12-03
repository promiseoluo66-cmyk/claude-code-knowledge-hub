# Agent Assembly Map

This document records the inspected implementation choices from the four pinned reference repositories. It is an integration map, not a claim that the four projects can be blindly merged.

## Decision

Use **oboard/claude-code-rev** as the first runtime candidate for a private, non-commercial evaluation because its restored tree includes a working generic OpenAI-compatible provider path. Do not combine the three overlapping source trees file-by-file: their core files are substantially identical, and mixing their restoration shims would create conflicts.

The runtime candidate is not yet approved for commercial use. Its repository states that it is a restored source tree with compatibility shims and degraded implementations. No permissive licence was identified in the inspected root. Obtain permission or a suitable licence before redistributing, publishing, or commercialising derivative code.

## What each reference contributes

| Reference | Useful material | Assembly decision |
|---|---|---|
| JrCx7scC/claude-code-source | Broad restored CLI/runtime tree; native modules; tool, MCP, session and command implementations | Reference for native/platform coverage and completeness checks. Its README attributes the code to Anthropic's distributed package and points to Anthropic terms; do not assume independent reuse rights. |
| T-Lab-CUHKSZ/claude-code | Build reconstruction, memory directory, config UI, background/dream-related systems, extension documentation | Reference for build and memory-system comparison. Its README labels the project research-only. |
| oboard/claude-code-rev | Restored CLI bootstrap, provider picker, generic OpenAI-compatible client, GitHub provider adapters, tools and permission layers | Candidate runtime for evaluating the existing tool loop and provider integration. Its own README warns that shims and degraded fallbacks remain. |
| sanbuphy/learn-coding-agent | Architecture explanation of the agent loop, tools, permissions, compaction, MCP, skills, memory and sub-agents; privacy and control analysis | Architecture and review checklist only; this repository is documentation, not a runnable application, and its README prohibits commercial use. |

## Overlap verified

The following core files are byte-identical between the three runnable trees: `src/query.ts`, `src/tools.ts`, `src/Task.ts`, `src/context.ts`. The `QueryEngine.ts`, `Tool.ts`, `main.tsx`, and `commands.ts` variants differ slightly. Therefore, copying all three trees together would duplicate the same runtime and introduce competing implementations.

## Existing systems to keep connected

1. **Agent loop:** `query.ts` and `QueryEngine.ts` own the model/tool cycle. Keep one loop; do not add a second competing loop.
2. **Tool registry and contracts:** `Tool.ts` and `tools.ts` define and register tools. All tool results must return through the existing loop.
3. **Execution and orchestration:** `services/tools/toolExecution.ts`, `toolOrchestration.ts`, and `StreamingToolExecutor.ts` handle execution and batching. Preserve their sequencing and error paths.
4. **Permissions:** use the existing permission hooks and tool-specific permission checks. Never enable a blanket bypass or YOLO mode as the default.
5. **Provider adapter:** `services/api/openaiCompatibleClient.ts` translates the runtime's Anthropic-shaped message/tool contract to OpenAI Chat Completions. GonkaRouter exposes this protocol, so a new model loop is unnecessary.
6. **Provider configuration:** `utils/model/providerConfig.ts` already resolves custom providers from the settings `providers` map, including `type: "openai-compatible"`, `baseURL`, `authTokenEnv`, and model IDs.
7. **MCP and skills:** keep MCP as the external tool bridge and skills as reusable workflow instructions; do not duplicate either with ad-hoc plugin runners.
8. **Memory and compaction:** keep durable memory separate from transient session history; use the existing compaction flow rather than inventing a second context manager.
9. **Verification:** use the repository's existing verification/test commands and add tests around provider configuration, tool-call round trips, permission denial, and session recovery before declaring the runtime usable.

## GonkaRouter / DeepSeek wiring

The candidate runtime already supports custom OpenAI-compatible providers. The supplied example at `config/gonka-provider.example.json` selects the GonkaRouter DeepSeek model and reads the key from the environment variable `GONKA_API_KEY`. This keeps credentials out of tracked files.

Verified against GonkaRouter's current public integration guide:
- OpenAI-compatible base URL: `https://api.gonkarouter.io/v1`
- Chat Completions endpoint: `/chat/completions`
- Authentication: Bearer token or `x-api-key`
- Tool calling and streaming are documented as supported.
- Current DeepSeek model ID shown in the model catalogue: `deepseek-ai/DeepSeek-V4-Flash-0731`.

The runtime's generic adapter sends Bearer authentication and translates tool calls. A real live test is still required with the user's own key and model access. Do not make that request until the account's free allowance and any possible charges are confirmed.

## Acceptance gates

- [ ] Confirm the chosen runtime's reuse permissions before redistributing or commercial use.
- [ ] Install and build the candidate runtime in a clean CI environment.
- [ ] Run its existing test suite and record all failures without hiding restoration gaps.
- [ ] Verify GonkaRouter model listing and a text-only completion using a secret stored outside source control.
- [ ] Verify a full tool-call round trip (model requests a tool, permission layer approves, tool runs, result returns, model completes).
- [ ] Verify denied tool calls do not execute.
- [ ] Verify session save/resume and context compaction.
- [ ] Verify MCP connection and one skill invocation.
- [ ] Keep publishing, merging, and deployment gated on explicit user approval.

## Important distinction

The 83 MB ZIP is a complete reference snapshot with four separate repositories and their Git metadata. It is not itself a single executable program. The assembly decisions above select compatible parts and avoid combining duplicate or legally restricted source trees.
