# MCP server integration

The runtime supports Model Context Protocol servers over **stdio** using the official TypeScript MCP client SDK.

## Configure servers

Create `.agent/mcp-servers.json` inside the project workspace. Start with `config/mcp-servers.example.json`.

Example structure:

```json
{
  "servers": {
    "my-tools": {
      "transport": "stdio",
      "command": "node",
      "args": ["./tools/my-mcp-server.mjs"],
      "cwd": ".",
      "env": {
        "SERVICE_TOKEN": "${SERVICE_TOKEN}"
      }
    }
  }
}
```

- Server names may contain letters, numbers, underscores and hyphens.
- Only stdio servers are currently supported.
- The server working directory must remain inside the selected workspace.
- The agent asks for approval before starting each server.
- The agent asks again before every MCP tool call.
- Only a small allowlist of normal process variables is inherited. API keys and other secrets are not passed to MCP processes automatically.
- Supply secrets by mapping a server variable to an existing environment variable, for example `"SERVICE_TOKEN": "${SERVICE_TOKEN}"`. Never put actual secrets in this JSON file.
- MCP tool output and descriptions are untrusted input. Review what a server does before approving it.

## Current limits

- Maximum 8 configured servers and 100 advertised tools.
- Tool results are capped at 50 KB of text.
- Remote Streamable HTTP transport, OAuth setup, MCP resources and MCP prompts are not implemented yet.
- A server that fails to start is skipped and reported; other configured servers may still connect.
