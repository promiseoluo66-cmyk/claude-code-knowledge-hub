import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { isDangerousCommand } from "../src/permissions.mjs";
import { executeTool } from "../src/tools.mjs";

const temp = path.join(process.cwd(), "test", ".runtime-test-workspace");

test("blocks common destructive commands", () => {
  assert.equal(isDangerousCommand("rm -rf /"), true);
  assert.equal(isDangerousCommand("git push origin main"), true);
  assert.equal(isDangerousCommand("git -C /workspace/project push origin main"), true);
  assert.equal(isDangerousCommand("npm publish"), true);
  assert.equal(isDangerousCommand("wrangler deploy"), true);
  assert.equal(isDangerousCommand("npm test"), false);
});

test("rejects workspace path traversal", async () => {
  await assert.rejects(() => executeTool("read_file", { path: "../../etc/passwd" }), /outside the selected workspace/);
});

test("rejects shell interpreters even when arguments are supplied", async () => {
  await assert.rejects(() => executeTool("run_command", { command: "bash", args: ["-c", "echo unsafe"] }), /Shell interpreters are disabled/);
});

test("creates nested files, reads them and searches content", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  try {
    const relative = path.relative(process.cwd(), path.join(temp, "nested", "sample.txt"));
    await executeTool("write_file", { path: relative, content: "alpha\nbeta target\ngamma", overwrite: false });
    assert.equal(await executeTool("read_file", { path: relative }), "alpha\nbeta target\ngamma");
    const result = await executeTool("search_files", { query: "beta target", path: path.relative(process.cwd(), temp) });
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].line, 2);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("rejects symlinks that escape the workspace", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  try {
    const outside = path.join(path.dirname(process.cwd()), "outside-workspace-test.txt");
    await fs.writeFile(outside, "outside");
    const link = path.join(temp, "escape-link");
    await fs.symlink(outside, link);
    const relative = path.relative(process.cwd(), link);
    await assert.rejects(() => executeTool("read_file", { path: relative }), /outside the selected workspace/);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
    await fs.rm(path.join(path.dirname(process.cwd()), "outside-workspace-test.txt"), { force: true });
  }
});

test("unknown tools fail closed", async () => {
  await assert.rejects(() => executeTool("unknown", {}), /Unknown tool/);
});

test("file edits require and honor the shared approval callback", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const relative = path.relative(process.cwd(), path.join(temp, "approved-edit.txt"));
  try {
    await fs.writeFile(path.join(temp, "approved-edit.txt"), "before");
    let requestedOperation = "";
    const denied = await executeTool("edit_file", { path: relative, old_text: "before", new_text: "after" }, {
      approve: async operation => {
        requestedOperation = operation;
        return { approved: false, reason: "denied for test" };
      }
    });
    assert.equal(denied.approved, false);
    assert.match(requestedOperation, /EDIT FILE/);
    assert.equal(await fs.readFile(path.join(temp, "approved-edit.txt"), "utf8"), "before");
    const approved = await executeTool("edit_file", { path: relative, old_text: "before", new_text: "after" }, {
      approve: async () => ({ approved: true })
    });
    assert.equal(approved.success, true);
    assert.equal(await fs.readFile(path.join(temp, "approved-edit.txt"), "utf8"), "after");
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("approved commands run without a shell through the injected approval callback", async () => {
  const result = await executeTool("run_command", {
    command: process.execPath,
    args: ["-e", "process.stdout.write('safe-test')"]
  }, { approve: async () => ({ approved: true }) });
  assert.equal(result.stdout, "safe-test");
  assert.equal(result.exitCode, 0);
});

test("project memory is persistent and updates require approval", async () => {
  const memoryDir = path.join(process.cwd(), ".agent");
  await fs.rm(memoryDir, { recursive: true, force: true });
  try {
    assert.equal(await executeTool("read_project_memory", {}), "No project memory has been saved yet.");
    const denied = await executeTool("update_project_memory", { content: "remember this" }, {
      approve: async () => ({ approved: false, reason: "denied for test" })
    });
    assert.equal(denied.approved, false);
    const approved = await executeTool("update_project_memory", { content: "Project uses Node.js." }, {
      approve: async () => ({ approved: true })
    });
    assert.equal(approved.success, true);
    assert.equal(await executeTool("read_project_memory", {}), "Project uses Node.js.");
  } finally {
    await fs.rm(memoryDir, { recursive: true, force: true });
  }
});

test("workspace skills can be listed and read safely", async () => {
  const skillsDir = path.join(process.cwd(), ".agent", "skills");
  await fs.rm(path.join(process.cwd(), ".agent"), { recursive: true, force: true });
  try {
    await fs.mkdir(path.join(skillsDir, "test-skill"), { recursive: true });
    await fs.writeFile(path.join(skillsDir, "test-skill", "SKILL.md"), "# Test skill\\nUse careful steps.");
    assert.deepEqual(await executeTool("list_skills", {}), ["test-skill"]);
    assert.equal(await executeTool("read_skill", { name: "test-skill" }), "# Test skill\\nUse careful steps.");
    await assert.rejects(() => executeTool("read_skill", { name: "../outside" }), /Invalid skill name/);
  } finally {
    await fs.rm(path.join(process.cwd(), ".agent"), { recursive: true, force: true });
  }
});

test("MCP manager is inert without a workspace server configuration", async () => {
  const { createMcpManager } = await import("../src/mcp.mjs");
  const manager = await createMcpManager({ workspaceRoot: process.cwd() });
  assert.deepEqual(manager.toolDefinitions, []);
  await manager.close();
  await manager.close();
});

test("connects to a local MCP stdio server and calls its tools with approval", { timeout: 12000 }, async () => {
  const { createMcpManager } = await import("../src/mcp.mjs");
  const agentDir = path.join(process.cwd(), ".agent");
  await fs.rm(agentDir, { recursive: true, force: true });
  await fs.mkdir(agentDir, { recursive: true });
  const config = {
    servers: {
      "test-server": {
        transport: "stdio",
        command: process.execPath,
        args: ["fixtures/mcp-server.mjs"],
        cwd: "."
      }
    }
  };
  await fs.writeFile(path.join(agentDir, "mcp-servers.json"), JSON.stringify(config));
  const approvals = [];
  let manager;
  try {
    manager = await createMcpManager({
      workspaceRoot: process.cwd(),
      approve: async operation => {
        approvals.push(operation);
        return { approved: true };
      }
    });
    assert.equal(manager.toolDefinitions.length, 4);
    assert.equal(manager.toolDefinitions.some(tool => tool.name.endsWith("oversized-schema")), false);
    assert.match(manager.toolDefinitions.find(tool => tool.name === "mcp__test-server__hostile").description, /UNTRUSTED MCP TOOL METADATA/);
    assert.equal(manager.toolDefinitions[0].name, "mcp__test-server__echo");
    const result = await manager.executeTool("mcp__test-server__echo", { text: "hello" });
    assert.match(result.content, /UNTRUSTED MCP OUTPUT/);
    assert.match(result.content, /echo:hello/);
    assert.equal(approvals.length, 2);
    assert.match(approvals[0], /START MCP SERVER test-server/);
    assert.match(approvals[1], /CALL MCP TOOL test-server\/echo/);
  } finally {
    await manager?.close();
    await fs.rm(agentDir, { recursive: true, force: true });
  }
});

test("Git inspection works and commits are denied without approval", async () => {
  const relative = "test/.git-approval-test.txt";
  const target = path.join(process.cwd(), relative);
  await fs.writeFile(target, "not committed");
  try {
    const branchName = await executeTool("git_branch", {});
    assert.ok(branchName.length > 0);
    const history = await executeTool("git_log", { limit: 1 });
    assert.ok(history.length > 0);
    const before = await executeTool("git_status", {});
    assert.match(before, /\.git-approval-test\.txt/);
    const denied = await executeTool("git_commit", { message: "test must not commit", paths: [relative] }, {
      approve: async () => ({ approved: false, reason: "denied for test" })
    });
    assert.equal(denied.approved, false);
    const staged = await executeTool("git_diff", { staged: true });
    assert.equal(staged.includes(".git-approval-test.txt"), false);
  } finally {
    await fs.rm(target, { force: true });
  }
});


test("applies a unified patch only after approval and preserves final newline", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const target = path.join(temp, "patch-target.txt");
  const relative = path.relative(process.cwd(), target);
  try {
    await fs.writeFile(target, "alpha\nbeta\nomega\n");
    const patch = "@@ -1,3 +1,3 @@\n alpha\n-beta\n+bravo\n omega";
    const denied = await executeTool("apply_patch", { path: relative, patch }, {
      approve: async () => ({ approved: false, reason: "denied for test" })
    });
    assert.equal(denied.approved, false);
    assert.equal(await fs.readFile(target, "utf8"), "alpha\nbeta\nomega\n");
    const approved = await executeTool("apply_patch", { path: relative, patch }, {
      approve: async operation => {
        assert.match(operation, /APPLY PATCH TO FILE/);
        return { approved: true };
      }
    });
    assert.equal(approved.success, true);
    assert.equal(await fs.readFile(target, "utf8"), "alpha\nbravo\nomega\n");
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("rejects malformed unified patches and context mismatches without modifying files", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const target = path.join(temp, "patch-invalid.txt");
  const relative = path.relative(process.cwd(), target);
  try {
    await fs.writeFile(target, "alpha\nbeta\n");
    await assert.rejects(() => executeTool("apply_patch", { path: relative, patch: "@@ broken @@\n-beta\n+gamma" }), /Malformed patch/);
    await assert.rejects(() => executeTool("apply_patch", { path: relative, patch: "@@ -1,1 +1,1 @@\n-wrong\n+gamma" }), /context does not match/);
    assert.equal(await fs.readFile(target, "utf8"), "alpha\nbeta\n");
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("rejects patch path traversal and no-op patches", async () => {
  await assert.rejects(() => executeTool("apply_patch", {
    path: "../../outside.txt",
    patch: "@@ -1,1 +1,1 @@\n-old\n+new"
  }), /outside the selected workspace/);
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const target = path.join(temp, "patch-noop.txt");
  try {
    await fs.writeFile(target, "same\n");
    await assert.rejects(() => executeTool("apply_patch", {
      path: path.relative(process.cwd(), target),
      patch: "@@ -1,1 +1,1 @@\n same"
    }), /Patch makes no changes/);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});


test("supports deleting all file content and rejects inconsistent output line numbers", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  const target = path.join(temp, "patch-delete-all.txt");
  const relative = path.relative(process.cwd(), target);
  try {
    await fs.writeFile(target, "only line\n");
    await assert.rejects(() => executeTool("apply_patch", {
      path: relative,
      patch: "@@ -1,1 +2,1 @@\n-only line\n+replacement"
    }, { approve: async () => ({ approved: true }) }), /inconsistent new-file line numbers/);
    assert.equal(await fs.readFile(target, "utf8"), "only line\n");
    const deleted = await executeTool("apply_patch", {
      path: relative,
      patch: "@@ -1,1 +0,0 @@\n-only line"
    }, { approve: async () => ({ approved: true }) });
    assert.equal(deleted.success, true);
    assert.equal(await fs.readFile(target, "utf8"), "");
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});


test("context estimate and stats report budget without model calls", async () => {
  const { estimateTokens, contextStats } = await import("../src/context.mjs");
  const messages = [{ role: "user", content: "abcdabcd" }];
  assert.equal(estimateTokens(messages), Math.ceil(JSON.stringify(messages).length / 4));
  const stats = contextStats(messages, 1);
  assert.equal(stats.overBudget, true);
  assert.equal(stats.remaining, 0);
  assert.ok(stats.percent > 100);
});

test("provider retries transient HTTP failures and succeeds on the next attempt", async () => {
  const { requestWithRetry } = await import("../src/provider.mjs");
  let attempts = 0, delays = [];
  const response = await requestWithRetry({
    url: "https://provider.invalid/messages",
    options: { method: "POST" },
    maxRetries: 2,
    baseDelayMs: 10,
    sleep: async ms => delays.push(ms),
    fetchImpl: async () => {
      attempts++;
      if (attempts === 1) return new Response("busy", { status: 503 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
  });
  assert.equal(response.status, 200);
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [10]);
});

test("provider does not retry permanent HTTP errors and returns the response", async () => {
  const { requestWithRetry } = await import("../src/provider.mjs");
  let attempts = 0;
  const response = await requestWithRetry({
    url: "https://provider.invalid/messages",
    options: {},
    sleep: async () => assert.fail("Permanent error must not retry"),
    fetchImpl: async () => { attempts++; return new Response("bad request", { status: 400 }); }
  });
  assert.equal(response.status, 400);
  assert.equal(attempts, 1);
});

test("provider retries temporary network errors with a bounded attempt count", async () => {
  const { requestWithRetry } = await import("../src/provider.mjs");
  let attempts = 0;
  await assert.rejects(() => requestWithRetry({
    url: "https://provider.invalid/messages",
    options: {},
    maxRetries: 1,
    sleep: async () => {},
    fetchImpl: async () => { attempts++; throw new Error("connection reset"); }
  }), /failed after 2 attempt/);
  assert.equal(attempts, 2);
});

test("MCP timeout closes the unresponsive process and a fresh manager reconnects", { timeout: 20000 }, async () => {
  const { createMcpManager } = await import("../src/mcp.mjs");
  const agentDir = path.join(process.cwd(), ".agent");
  await fs.rm(agentDir, { recursive: true, force: true });
  await fs.mkdir(agentDir, { recursive: true });
  const config = {
    servers: {
      "test-server": {
        transport: "stdio",
        command: process.execPath,
        args: ["fixtures/mcp-server.mjs"],
        cwd: "."
      }
    }
  };
  await fs.writeFile(path.join(agentDir, "mcp-servers.json"), JSON.stringify(config));
  let manager;
  try {
    manager = await createMcpManager({
      workspaceRoot: process.cwd(),
      approve: async () => ({ approved: true })
    });
    assert.ok(manager.toolDefinitions.some(tool => tool.name === "mcp__test-server__hang"));
    await assert.rejects(
      () => manager.executeTool("mcp__test-server__hang", {}),
      /timed out; the unresponsive server connection was closed/i
    );
    await assert.rejects(
      () => manager.executeTool("mcp__test-server__echo", { text: "after-timeout" }),
      /not connected or not registered/i
    );
    await manager.close();
    manager = await createMcpManager({
      workspaceRoot: process.cwd(),
      approve: async () => ({ approved: true })
    });
    const recovered = await manager.executeTool("mcp__test-server__echo", { text: "recovered" });
    assert.match(recovered.content, /echo:recovered/);
  } finally {
    await manager?.close();
    await fs.rm(agentDir, { recursive: true, force: true });
  }
});

test("MCP tool metadata and structured outputs enforce size limits", { timeout: 12000 }, async () => {
  const { createMcpManager } = await import("../src/mcp.mjs");
  const agentDir = path.join(process.cwd(), ".agent");
  await fs.rm(agentDir, { recursive: true, force: true });
  await fs.mkdir(agentDir, { recursive: true });
  await fs.writeFile(path.join(agentDir, "mcp-servers.json"), JSON.stringify({
    servers: {
      "test-server": {
        transport: "stdio",
        command: process.execPath,
        args: ["fixtures/mcp-server.mjs"],
        cwd: "."
      }
    }
  }));
  let manager;
  try {
    manager = await createMcpManager({ workspaceRoot: process.cwd(), approve: async () => ({ approved: true }) });
    assert.equal(manager.toolDefinitions.some(tool => tool.name.endsWith("oversized-schema")), false);
    const hostile = manager.toolDefinitions.find(tool => tool.name.endsWith("hostile"));
    assert.ok(hostile.description.length < 2200);
    const result = await manager.executeTool("mcp__test-server__oversized", {});
    assert.ok(result.content.length < 50200);
    assert.equal(result.structuredContent.truncated, true);
    assert.ok(result.structuredContent.preview.length <= 50000);
  } finally {
    await manager?.close();
    await fs.rm(agentDir, { recursive: true, force: true });
  }
});

