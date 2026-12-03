# Independent Coding Agent Runtime

An executable coding-agent foundation using GonkaRouter's Anthropic-compatible Messages API and DeepSeek. This is an independent implementation; it does not vendor the restored Claude Code source tree.

## Requirements

- Node.js 22+
- A GonkaRouter API key stored as `GONKA_API_KEY`
- A workspace directory
- Git installed for Git status/diff tools

## Run

```sh
cd runtime
export GONKA_API_KEY="your-key"
export AGENT_WORKSPACE="/absolute/path/to/project"
npm ci
npm run check
npm test
npm start
```

You can also provide a one-shot task:

```sh
npm start -- "Inspect this project and explain how it works"
```

The default model is `deepseek-ai/DeepSeek-V4-Flash-0731`; override it with `ANTHROPIC_MODEL`. The default endpoint is `https://api.gonkarouter.io`; override it with `ANTHROPIC_BASE_URL`. The API key is read only from the environment and is never written into the session file. MCP server configuration is documented in [MCP integration](../docs/MCP_INTEGRATION.md).

## Available tools

- List workspace files and folders.
- Search text across workspace files (dependency/build directories are skipped).
- Read files.
- Create new files.
- Edit exact text matches (interactive approval required).
- Apply single-file unified diff hunks with exact context and line-number checks (interactive approval required).
- Overwrite existing files (interactive approval required).
- Run individual executables with argument arrays (interactive approval required; shell interpreters are blocked).
- Inspect Git status, current branch, history and diffs.
- Create local Git commits from explicitly listed files (approval required; no push).
- Read and update persistent project memory (updates require approval).
- Connect approved local MCP stdio servers and expose their tools (each server start and each tool call require approval).
- Discover and read workspace skills from `.agent/skills/*/SKILL.md`.

## Sessions

Interactive conversations are saved between launches under `~/.rapid-agent/sessions`, keyed to the workspace path. Session files are created with owner-only permissions. Enter `/context` to inspect the approximate context size without using the model. Enter `/compact` to request a model-generated summary of older messages while retaining recent turns; this sends a Gonka API request and is only run when you explicitly type the command. Enter `/clear` to remove the current conversation. Enter `exit` or `quit` to leave.

## Safety boundaries

- Workspace path traversal and symlinks that resolve outside the workspace are rejected.
- New files are created without overwriting existing files by default.
- Edits, overwrites and command execution require explicit interactive approval.
- Shell interpreters are blocked; commands are executed without a shell.
- Local Git commits require approval and only stage explicitly listed files.
- The runtime does not expose Git push, deployment or publishing tools.
- Non-interactive command execution is denied.

## Current development status

This is an early executable runtime, not the finished product. It now has a multi-turn tool loop, streamed Messages API responses, core workspace tools, read-only Git inspection, persistent local sessions, project memory, workspace skill discovery and permission-gated local MCP stdio integration. The current automated suite includes 28 tests, covering approximate context estimation, mocked explicit compaction, over-budget blocking, and bounded provider retries for transient failures. CI is being rerun after the latest reliability changes; do not treat this new test count as verified until that run finishes. Context is never automatically compacted; oversized conversations are stopped and the CLI directs you to `/compact`. Provider requests now retry selected transient network/HTTP failures a limited number of times and use a configurable request timeout (`AGENT_REQUEST_TIMEOUT_MS`, default 60 seconds). Retry count is configurable with `AGENT_PROVIDER_RETRIES` (default 2).
