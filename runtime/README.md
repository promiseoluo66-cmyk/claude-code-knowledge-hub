# Independent Coding Agent Runtime

An executable coding-agent foundation using Wekoya Bridge's OpenAI-compatible Chat Completions API. This is an independent implementation; it does not vendor the restored Claude Code source tree.

## Requirements

- Node.js 22+
- A Wekoya Bridge API key stored as `WEKOYA_API_KEY` in the trusted parent environment
- A workspace directory
- Git installed for Git status/diff tools

## Run

```sh
cd runtime
export WEKOYA_API_KEY="your-key"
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

The default model is `deepseek-v4-flash`; override it with `WEKOYA_MODEL`. The default endpoint is `https://wekoya-api.wekoya.tech/v1`; override it with `WEKOYA_BASE_URL` only with an approved compatible Bridge endpoint. The API key is read only from the trusted parent environment and is never written into session files or passed to child workers.

See [Wekoya Bridge integration](../docs/WEKOYA_ROUTER.md) and [MCP integration](../docs/MCP_INTEGRATION.md).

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

## Sessions and context

Interactive conversations are saved between launches under `~/.rapid-agent/sessions`, keyed to the workspace path. Session files use owner-only permissions. Enter `/context` to inspect the approximate context size without a model request. Enter `/compact` to request a Wekoya-generated summary of older messages while retaining recent turns; this sends a provider request and is only run when you explicitly type the command. Enter `/clear` to remove the current conversation. Enter `exit` or `quit` to leave.

## Portable settings

The interactive CLI supports:
- `/settings export <file>` — export non-secret runtime preferences to a new JSON file.
- `/settings import <file>` — validate a previously exported file and import it into the agent profile after confirmation.

The portable allowlist contains the model, Wekoya base URL, context budget, maximum output tokens, request timeout, and retry count. The API key, session history, workspace files, MCP server configuration, and other secrets are never exported. Environment variables take priority over saved preferences. Settings files use owner-only permissions; imports are size-limited and validated, and symbolic-link paths are rejected.

## Safety boundaries

- Workspace path traversal and symlinks that resolve outside the workspace are rejected.
- New files are created without overwriting existing files by default.
- Edits, overwrites and command execution require explicit interactive approval.
- Shell interpreters are blocked; commands are executed without a shell.
- Local Git commits require approval and only stage explicitly listed files.
- The runtime does not expose Git push, deployment or publishing tools.
- Non-interactive command execution is denied.
- Wekoya is the only configured model provider; there is no automatic fallback.

## Phone interface decision

Version 1 remains a local CLI. A hosted browser interface is deferred because it would require hosting, authentication, ongoing maintenance, and a deployment decision. No hosting, billing, or deployment is required for the current release.

## Current development status

This is an early executable runtime, not the finished product. It includes a multi-turn tool loop, streamed Wekoya Chat Completions responses, core workspace tools, read-only Git inspection, persistent sessions, project memory, workspace skill discovery, permission-gated local MCP stdio integration, and isolated child workers. Automated tests use mocked provider responses and do not verify live Wekoya account access, model permissions, or balance. Live provider verification remains pending explicit user approval. Context is never automatically compacted; oversized conversations are stopped and the CLI directs you to `/compact`. Provider streaming rejects malformed event JSON, invalid tool-input shapes, incomplete tool calls, and interrupted responses before partial tool calls can execute. Provider requests use bounded retries and configurable timeouts. Child workers receive no provider credentials, and their model requests are brokered by the trusted parent.
