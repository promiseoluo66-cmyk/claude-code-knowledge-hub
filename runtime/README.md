# Independent Coding Agent Runtime

A first executable runtime pass using GonkaRouter's Anthropic-compatible Messages API. This is an independent implementation; it does not vendor the restored Claude Code source tree.

## Requirements

- Node.js 22+
- A GonkaRouter API key stored as `GONKA_API_KEY`
- A workspace directory

## Run

```sh
cd runtime
export GONKA_API_KEY="your-key"
export AGENT_WORKSPACE="/absolute/path/to/project"
npm test
npm start -- "Inspect this project and report its structure"
```

The API key is never written to disk by this runtime. The model is configured with `ANTHROPIC_MODEL` (default: `deepseek-ai/DeepSeek-V4-Flash-0731`), and the endpoint with `ANTHROPIC_BASE_URL` (default: `https://api.gonkarouter.io`).

## Current safety boundaries

- Workspace path traversal is rejected.
- New files are created without overwriting existing files by default.
- File overwrites and command execution require an interactive typed approval.
- Destructive command patterns are blocked.
- Commands are executed without a shell, preventing shell metacharacter expansion.
- Non-interactive command execution is denied.

This is the first runtime slice, not a finished product. Streaming, robust edit/patch operations, Git tools, persistent sessions, memory, MCP, skills, UI, and broader permission policies remain to be implemented and tested.
