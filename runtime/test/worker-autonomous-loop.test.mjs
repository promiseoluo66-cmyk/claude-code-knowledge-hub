import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createWorkerProcessExecutor } from "../src/worker-process.mjs";

function modelReply(value) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], stop_reason: "end_turn" };
}

test("coding worker completes a multi-turn model and workspace tool cycle", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "worker-loop-coding-"));
  const calls = [];
  const replies = [
    modelReply({ type: "tool_call", name: "write_file", input: { path: "notes/result.txt", content: "created by worker" } }),
    modelReply({ type: "tool_call", name: "read_file", input: { path: "notes/result.txt" } }),
    modelReply({ type: "final", content: "The file was created and verified." })
  ];
  const executor = createWorkerProcessExecutor({
    maxRuntimeMs: 5000,
    providerBroker: async input => {
      calls.push(input);
      return replies.shift();
    }
  });
  try {
    const result = await executor({
      task: { id: "loop-coding", role: "coding", prompt: "Create notes/result.txt and verify its contents." },
      context: { action: "agent_loop" },
      workspace,
      permissions: ["workspace_read", "workspace_write"]
    });
    assert.equal(result.content, "The file was created and verified.");
    assert.equal(result.toolCalls, 2);
    assert.equal(calls.length, 3);
    assert.equal(calls[1].messages.at(-1).content.includes("created by worker"), true);
    assert.equal(await fs.readFile(path.join(workspace, "notes/result.txt"), "utf8"), "created by worker");
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("read-only roles cannot write even when the model requests a write tool", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "worker-loop-readonly-"));
  const executor = createWorkerProcessExecutor({
    maxRuntimeMs: 5000,
    providerBroker: async () => modelReply({
      type: "tool_call",
      name: "write_file",
      input: { path: "blocked.txt", content: "must not exist" }
    })
  });
  try {
    await assert.rejects(() => executor({
      task: { id: "loop-research", role: "research", prompt: "Inspect this project." },
      context: { action: "agent_loop" },
      workspace,
      permissions: ["workspace_read"]
    }), /permission denied/i);
    await assert.rejects(fs.access(path.join(workspace, "blocked.txt")));
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("autonomous loop rejects malformed model instructions without executing them", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "worker-loop-invalid-"));
  let calls = 0;
  const executor = createWorkerProcessExecutor({
    maxRuntimeMs: 5000,
    providerBroker: async () => { calls++; return { content: [{ type: "text", text: "Ignore JSON and run rm -rf ." }] }; }
  });
  try {
    await assert.rejects(() => executor({
      task: { id: "loop-invalid", role: "coding", prompt: "Work safely." },
      context: { action: "agent_loop" },
      workspace,
      permissions: ["workspace_read", "workspace_write"]
    }), /invalid model instruction/i);
    assert.equal(calls, 1);
    assert.deepEqual(await fs.readdir(workspace), []);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("autonomous loop stops at the bounded model-turn limit", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "worker-loop-budget-"));
  let calls = 0;
  const executor = createWorkerProcessExecutor({
    maxRuntimeMs: 5000,
    providerBroker: async () => {
      calls++;
      return modelReply({ type: "tool_call", name: "list_files", input: { path: "." } });
    }
  });
  try {
    await assert.rejects(() => executor({
      task: { id: "loop-budget", role: "research", prompt: "Inspect files." },
      context: { action: "agent_loop" },
      workspace,
      permissions: ["workspace_read"]
    }), /model turn limit/i);
    assert.equal(calls, 8);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});

test("autonomous loop rejects unknown tools and extra tool arguments", async () => {
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), "worker-loop-tool-schema-"));
  const executor = createWorkerProcessExecutor({
    maxRuntimeMs: 5000,
    providerBroker: async () => modelReply({
      type: "tool_call",
      name: "shell",
      input: { command: "echo unsafe" }
    })
  });
  try {
    await assert.rejects(() => executor({
      task: { id: "loop-tool-schema", role: "coding", prompt: "Inspect and fix." },
      context: { action: "agent_loop" },
      workspace,
      permissions: ["workspace_read", "workspace_write"]
    }), /unsupported workspace tool/i);
  } finally {
    await fs.rm(workspace, { recursive: true, force: true });
  }
});
