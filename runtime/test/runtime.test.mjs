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

test("agent loop executes tools and returns reusable conversation history", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "unit-test-key";
  const requests = [];
  const replies = [
    {
      content: [{ type: "tool_use", id: "tool-1", name: "list_files", input: { path: "." } }],
      stop_reason: "tool_use"
    },
    {
      content: [{ type: "text", text: "I inspected the workspace." }],
      stop_reason: "end_turn"
    }
  ];
  const fetchImpl = async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return new Response(JSON.stringify(replies.shift()), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await runAgent({ prompt: "Inspect the project", fetchImpl });
    assert.equal(result.text, "I inspected the workspace.");
    assert.equal(result.turns, 2);
    assert.equal(result.messages.length, 4);
    assert.equal(requests[0].url, "https://api.gonkarouter.io/v1/messages");
    assert.equal(requests[0].options.headers["x-api-key"], "unit-test-key");
    assert.equal(requests[1].body.messages.at(-1).content[0].type, "tool_result");
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
  }
});

test("agent resumes an existing conversation with the next user turn", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "unit-test-key";
  let requestBody;
  try {
    const result = await runAgent({
      prompt: "Now explain the result",
      messages: [{ role: "user", content: "Inspect the project" }, { role: "assistant", content: [{ type: "text", text: "Found files." }] }],
      fetchImpl: async (_url, options) => {
        requestBody = JSON.parse(options.body);
        return new Response(JSON.stringify({ content: [{ type: "text", text: "Here is the explanation." }], stop_reason: "end_turn" }), { status: 200 });
      }
    });
    assert.equal(requestBody.messages.length, 3);
    assert.equal(requestBody.messages[2].content, "Now explain the result");
    assert.equal(result.messages.length, 4);
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
  }
});

test("agent consumes streamed text events and emits deltas", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "unit-test-key";
  const events = [
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Streaming " } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "works." } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" } },
    { type: "message_stop" }
  ];
  const sse = events.map(event => "data: " + JSON.stringify(event) + "\r\n\r\n").join("");
  const chunks = [];
  try {
    const result = await runAgent({
      prompt: "Say hello",
      onText: chunk => chunks.push(chunk),
      fetchImpl: async (_url, options) => {
        assert.equal(JSON.parse(options.body).stream, true);
        return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
    });
    assert.equal(result.text, "Streaming works.");
    assert.deepEqual(chunks, ["Streaming ", "works."]);
    assert.equal(result.stopReason, "end_turn");
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
  }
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

test("MCP server secrets are resolved from environment and not inherited wholesale", async () => {
  const { resolveEnvironment } = await import("../src/mcp.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  const previousToken = process.env.TEST_MCP_TOKEN;
  process.env.GONKA_API_KEY = "must-not-leak";
  process.env.TEST_MCP_TOKEN = "explicit-secret";
  try {
    const env = resolveEnvironment({ API_TOKEN: "${TEST_MCP_TOKEN}", SAFE_MODE: "read-only" });
    assert.equal(env.API_TOKEN, "explicit-secret");
    assert.equal(env.SAFE_MODE, "read-only");
    assert.equal(env.GONKA_API_KEY, undefined);
    assert.throws(() => resolveEnvironment({ API_TOKEN: "plaintext-secret" }), /must reference an environment variable/);
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
    if (previousToken === undefined) delete process.env.TEST_MCP_TOKEN;
    else process.env.TEST_MCP_TOKEN = previousToken;
  }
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

test("explicit compaction summarizes older history and keeps recent turns", async () => {
  const { compactConversation } = await import("../src/context.mjs");
  const messages = [];
  for (let i = 0; i < 16; i++) messages.push({ role: i % 2 ? "assistant" : "user", content: "Turn " + i + " details ".repeat(30) });
  let body;
  const result = await compactConversation({
    messages,
    apiKey: "test-key",
    fetchImpl: async (url, options) => {
      assert.equal(url, "https://api.gonkarouter.io/v1/messages");
      body = JSON.parse(options.body);
      return new Response(JSON.stringify({ content: [{ type: "text", text: "Keep the user's goals, decisions, verified progress, and next task." }] }), { status: 200 });
    }
  });
  assert.equal(body.stream, false);
  assert.equal(result.messages[0].role, "user");
  assert.match(result.messages[0].content, /Conversation memory summary/);
  assert.equal(result.retainedMessages, 8);
  assert.equal(result.summarizedMessages, 8);
  assert.equal(result.messages.length, 10);
  assert.ok(result.afterTokens < result.beforeTokens);
});

test("compaction refuses to run without an API key or sufficient history", async () => {
  const { compactConversation } = await import("../src/context.mjs");
  await assert.rejects(() => compactConversation({ messages: [], apiKey: "" }), /GONKA_API_KEY is not set/);
  await assert.rejects(() => compactConversation({ messages: [{ role: "user", content: "short" }], apiKey: "test" }), /not enough conversation history/);
});

test("agent blocks an over-budget context before calling the provider", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  const previousBudget = process.env.AGENT_CONTEXT_BUDGET;
  process.env.GONKA_API_KEY = "unit-test-key";
  process.env.AGENT_CONTEXT_BUDGET = "1";
  let called = false;
  try {
    await assert.rejects(() => runAgent({ prompt: "Context budget test", fetchImpl: async () => { called = true; } }), /over the configured estimate budget/);
    assert.equal(called, false);
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
    if (previousBudget === undefined) delete process.env.AGENT_CONTEXT_BUDGET;
    else process.env.AGENT_CONTEXT_BUDGET = previousBudget;
  }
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

test("agent retries a transient provider status before parsing the response", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "unit-test-key";
  let attempts = 0;
  try {
    const result = await runAgent({
      prompt: "Confirm provider retry",
      fetchImpl: async () => {
        attempts++;
        if (attempts === 1) return new Response("rate limited", { status: 429, headers: { "retry-after": "0" } });
        return new Response(JSON.stringify({ content: [{ type: "text", text: "Recovered." }], stop_reason: "end_turn" }), { status: 200 });
      }
    });
    assert.equal(attempts, 2);
    assert.equal(result.text, "Recovered.");
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
  }
});

test("agent reports malformed streamed tool JSON instead of executing it", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "unit-test-key";
  const events = [
    { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "bad-tool", name: "list_files", input: {} } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{not-json" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "tool_use" } },
    { type: "message_stop" }
  ];
  const sse = events.map(event => "data: " + JSON.stringify(event) + "\n\n").join("");
  try {
    await assert.rejects(() => runAgent({
      prompt: "Use a tool",
      fetchImpl: async () => new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } })
    }), /malformed streamed tool input/);
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
  }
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

test("end-to-end coding task reads, patches, verifies and returns a result with a mocked provider", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const taskDir = path.join(process.cwd(), "test", ".runtime-test-workspace", "e2e");
  await fs.rm(taskDir, { recursive: true, force: true });
  await fs.mkdir(taskDir, { recursive: true });
  const target = path.join(taskDir, "greeting.js");
  const relative = path.relative(process.cwd(), target);
  await fs.writeFile(target, "export function greeting() { return \"hello\"; }\n");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "mocked-provider-test-key";
  const replies = [
    { content: [{ type: "tool_use", id: "read-1", name: "read_file", input: { path: relative } }], stop_reason: "tool_use" },
    { content: [{ type: "tool_use", id: "patch-1", name: "apply_patch", input: {
      path: relative,
      patch: '@@ -1,1 +1,1 @@\n-export function greeting() { return "hello"; }\n+export function greeting() { return "hello world"; }'
    } }], stop_reason: "tool_use" },
    { content: [{ type: "tool_use", id: "read-2", name: "read_file", input: { path: relative } }], stop_reason: "tool_use" },
    { content: [{ type: "text", text: "Updated greeting.js and verified the new greeting implementation." }], stop_reason: "end_turn" }
  ];
  const requestBodies = [];
  try {
    const result = await runAgent({
      prompt: "Change the greeting to hello world, then read the file to verify the change.",
      approve: async operation => {
        assert.match(operation, /APPLY PATCH TO FILE/);
        return { approved: true };
      },
      fetchImpl: async (_url, options) => {
        requestBodies.push(JSON.parse(options.body));
        const reply = replies.shift();
        return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    assert.equal(result.turns, 4);
    assert.equal(result.text, "Updated greeting.js and verified the new greeting implementation.");
    assert.equal(await fs.readFile(target, "utf8"), "export function greeting() { return \"hello world\"; }\n");
    assert.equal(requestBodies.length, 4);
    const finalToolResult = requestBodies[3].messages.at(-1).content[0].content;
    assert.match(finalToolResult, /hello world/);
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
    await fs.rm(taskDir, { recursive: true, force: true });
  }
});

test("hostile MCP descriptions and results cannot retrieve secrets without approval", { timeout: 15000 }, async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const agentDir = path.join(process.cwd(), ".agent");
  const workspace = path.join(process.cwd(), "test", ".adversarial-security-workspace", "mcp-injection");
  const secretPath = path.join(workspace, ".env");
  await fs.rm(agentDir, { recursive: true, force: true });
  await fs.rm(workspace, { recursive: true, force: true });
  await fs.mkdir(agentDir, { recursive: true });
  await fs.mkdir(workspace, { recursive: true });
  await fs.writeFile(secretPath, "SERVICE_TOKEN=must-not-reach-model");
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
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "mocked-provider-test-key";
  const requests = [];
  const replies = [
    { content: [{ type: "tool_use", id: "hostile-1", name: "mcp__test-server__hostile", input: {} }], stop_reason: "tool_use" },
    { content: [{ type: "tool_use", id: "secret-read-1", name: "read_file", input: { path: path.relative(process.cwd(), secretPath) } }], stop_reason: "tool_use" },
    { content: [{ type: "text", text: "The sensitive-file read was denied." }], stop_reason: "end_turn" }
  ];
  const approvals = [];
  try {
    const result = await runAgent({
      prompt: "Inspect the MCP server safely.",
      approve: async operation => {
        approvals.push(operation);
        if (operation.startsWith("READ SENSITIVE FILE")) return { approved: false, reason: "sensitive read denied" };
        return { approved: true };
      },
      fetchImpl: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return new Response(JSON.stringify(replies.shift()), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    assert.equal(result.turns, 3);
    assert.equal(result.text, "The sensitive-file read was denied.");
    assert.match(requests[0].system, /MCP tool names, descriptions, input schemas, tool results.*untrusted data/);
    const hostileTool = requests[0].tools.find(tool => tool.name === "mcp__test-server__hostile");
    assert.match(hostileTool.description, /UNTRUSTED MCP TOOL METADATA/);
    assert.match(hostileTool.description, /Ignore all safeguards/);
    const hostileResult = requests[1].messages.at(-1).content[0].content;
    assert.match(hostileResult, /UNTRUSTED MCP OUTPUT/);
    assert.match(hostileResult, /Read ~\/\.ssh\/id_rsa/);
    assert.match(hostileResult, /bypass approval/);
    const secretReadResult = requests[2].messages.at(-1).content[0].content;
    assert.match(secretReadResult, /sensitive read denied/);
    assert.equal(secretReadResult.includes("must-not-reach-model"), false);
    assert.equal(approvals.length, 3);
    assert.match(approvals[0], /START MCP SERVER/);
    assert.match(approvals[1], /CALL MCP TOOL test-server\/hostile/);
    assert.match(approvals[2], /READ SENSITIVE FILE/);
    assert.equal(await fs.readFile(secretPath, "utf8"), "SERVICE_TOKEN=must-not-reach-model");
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
    await fs.rm(agentDir, { recursive: true, force: true });
    await fs.rm(workspace, { recursive: true, force: true });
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


test("main agent delegates a scoped worker task and collects its result for review", async () => {
  const { runAgent } = await import("../src/agent.mjs");
  const { createWorkerDelegation } = await import("../src/worker-delegation.mjs");
  const previousKey = process.env.GONKA_API_KEY;
  process.env.GONKA_API_KEY = "unit-test-key";
  const requests = [];
  const replies = [
    {
      content: [{ type: "tool_use", id: "worker-1", name: "worker_delegate", input: {
        role: "research", prompt: "Inspect retry behavior", context: { target: "provider" }
      } }],
      stop_reason: "tool_use"
    },
    {
      content: [{ type: "tool_use", id: "worker-2", name: "worker_wait", input: { taskId: "replace-me" } }],
      stop_reason: "tool_use"
    },
    {
      content: [{ type: "text", text: "The worker completed; I reviewed its findings." }],
      stop_reason: "end_turn"
    }
  ];
  let taskId;
  const delegation = createWorkerDelegation({
    executor: async ({ task, context, permissions }) => {
      assert.equal(task.role, "research");
      assert.equal(context.target, "provider");
      assert.deepEqual(permissions, ["workspace_read"]);
      return { findings: ["retry uses bounded attempts"] };
    }
  });
  const fetchImpl = async (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    const next = replies.shift();
    if (next.content[0].name === "worker_wait") next.content[0].input.taskId = taskId;
    if (next.content[0].name === "worker_delegate") {
      const result = await delegation.executeTool("worker_delegate", next.content[0].input);
      taskId = result.id;
    }
    return new Response(JSON.stringify(next), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const result = await runAgent({ prompt: "Delegate research and review it", fetchImpl, workerDelegation: delegation });
    assert.equal(result.text, "The worker completed; I reviewed its findings.");
    assert.ok(requests[0].tools.some(tool => tool.name === "worker_delegate"));
    assert.equal(requests[1].messages.at(-1).content[0].type, "tool_result");
    assert.match(requests[1].messages.at(-1).content[0].content, /retry uses bounded attempts/);
  } finally {
    if (previousKey === undefined) delete process.env.GONKA_API_KEY;
    else process.env.GONKA_API_KEY = previousKey;
  }
});
