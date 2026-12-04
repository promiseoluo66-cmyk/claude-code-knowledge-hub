import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMcpManager } from "../src/mcp.mjs";

test("MCP initialization timeout closes the unresponsive server and does not expose tools", { timeout: 10000 }, async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "rapid-agent-mcp-init-timeout-"));
  const agentDir = path.join(workspace, ".agent");
  const notices = [];
  let manager;
  try {
    await fs.mkdir(agentDir, { recursive: true });
    await fs.writeFile(path.join(agentDir, "mcp-servers.json"), JSON.stringify({
      servers: {
        "slow-init": {
          transport: "stdio",
          command: process.execPath,
          args: [path.join(process.cwd(), "fixtures", "mcp-server.mjs")],
          cwd: ".",
          env: { MCP_TEST_HANG_INITIALIZE: "1" }
        }
      }
    }));
    manager = await createMcpManager({
      workspaceRoot: workspace,
      approve: async () => ({ approved: true }),
      onNotice: notice => notices.push(notice)
    });
    assert.deepEqual(manager.toolDefinitions, []);
    assert.ok(notices.some(notice => /MCP server initialization timed out/.test(notice)), notices.join("\n"));
  } finally {
    await manager?.close();
    await fs.rm(workspace, { recursive: true, force: true });
  }
});
