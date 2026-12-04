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

## Portable settings

The interactive CLI supports:

- `/settings export <file>` — export the current non-secret runtime preferences to a new JSON file.
- `/settings import <file>` — validate a previously exported file and import it into `~/.rapid-agent/settings.json`. The CLI asks for confirmation and applies it on the next launch.

The portable allowlist contains the model, HTTPS provider base URL, context budget, maximum output tokens, request timeout, and retry count. The API key, session history, workspace files, MCP server configuration, and other secrets are never exported. Environment variables take priority over saved preferences. Settings files use owner-only permissions; imports are size-limited and validated, and symbolic-link paths are rejected.

## Safety boundaries

- Workspace path traversal and symlinks that resolve outside the workspace are rejected.
- New files are created without overwriting existing files by default.
- Edits, overwrites and command execution require explicit interactive approval.
- Shell interpreters are blocked; commands are executed without a shell.
- Local Git commits require approval and only stage explicitly listed files.
- The runtime does not expose Git push, deployment or publishing tools.
- Non-interactive command execution is denied.

## Phone interface decision

Version 1 remains a local CLI. A hosted browser interface is deferred: it would require a hosting and authentication design, ongoing maintenance, and a deployment decision. No hosting, billing, or deployment is required for the current release.

## Current development status

This is an early executable runtime, not the finished product. It has a multi-turn tool loop, streamed Messages API responses, core workspace tools, read-only Git inspection, persistent local sessions, project memory, workspace skill discovery and permission-gated local MCP stdio integration. The latest verified CI run (before the Stage 5 settings addition) passed the clean dependency install (`npm ci --ignore-scripts`), production dependency audit, dependency-tree verification, JavaScript syntax checks and all 68 runtime tests. Coverage includes provider cancellation propagation (including pre-aborted requests), cancellation without retrying, bounded retry after request timeouts, MCP initialization-timeout cleanup, MCP tool-call timeout shutdown and fresh-manager reconnection, plus a complete mocked-provider coding task that reads a file, applies an approved patch, rereads the file, and checks the final result. Session recovery tests enforce a 10 MB file-size ceiling and a 5,000-message ceiling, quarantine corrupt files and session symlinks without following them, reject symlinked parent directories, preserve damaged directory contents, test concurrent saves from six independent processes, kill a writer during temporary-file creation, and verify the containing directory is synced after atomic replacement. MCP tool descriptions/results are explicitly marked untrusted; metadata schemas, descriptions, text output and structured output are size-bounded. Sensitive workspace files (`.env`, private keys, credential files and secret directories) require explicit approval to read or create and are excluded from text search. Sensitive new files are created with owner-only permissions. Approved file replacements use unique temporary names, preserve existing file permissions (or enforce owner-only permissions for sensitive files), sync file contents before atomic replacement, and sync the containing directory where supported. CI's production dependency audit currently reports zero vulnerabilities, and the full dependency tree verifies cleanly. The coding-task test uses a mocked provider and does not verify live GonkaRouter access. Context is never automatically compacted; oversized conversations are stopped and the CLI directs you to `/compact`. Provider streaming rejects malformed event JSON, invalid tool-input shapes, incomplete content blocks, and responses interrupted before the terminal event; incomplete tool calls are discarded before execution. Provider requests retry selected transient network/HTTP failures a limited number of times and use a configurable request timeout (`AGENT_REQUEST_TIMEOUT_MS`, default 60 seconds). Retry count is configurable with `AGENT_PROVIDER_RETRIES` (default 2). Caller cancellation is combined with the per-attempt timeout signal and is never retried.
