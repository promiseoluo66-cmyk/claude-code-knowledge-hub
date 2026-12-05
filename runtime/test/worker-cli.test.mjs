import test from "node:test";
import assert from "node:assert/strict";
import { handleWorkerCommand } from "../src/worker-cli.mjs";

function createFakeDelegation() {
  const tasks = [
    { id: "task-123", role: "research", status: "running", createdAt: "2026-12-05T08:00:00.000Z", result: null, error: null }
  ];
  const calls = [];
  return {
    calls,
    list: () => tasks,
    get: id => tasks.find(task => task.id === id) || null,
    wait: async id => { calls.push(["wait", id]); return { ...tasks[0], status: "completed", result: { output: "finished" } }; },
    cancel: id => { calls.push(["cancel", id]); return id === "task-123"; }
  };
}

test("lists workers with bounded, useful status fields", async () => {
  const lines = [];
  const result = await handleWorkerCommand({ input: "/workers", delegation: createFakeDelegation(), write: line => lines.push(line) });
  assert.equal(result.handled, true);
  assert.match(lines.join("\n"), /task-123/);
  assert.match(lines.join("\n"), /research/);
  assert.match(lines.join("\n"), /running/);
});

test("shows one worker's details and result without exposing context", async () => {
  const delegation = createFakeDelegation();
  delegation.get = id => ({ id, role: "testing", status: "completed", createdAt: "2026-12-05T08:00:00Z", result: { output: "safe result" }, error: null, context: { secret: "must-not-print" } });
  const lines = [];
  await handleWorkerCommand({ input: "/workers task-123", delegation, write: line => lines.push(line) });
  assert.match(lines.join("\n"), /safe result/);
  assert.equal(lines.join("\n").includes("must-not-print"), false);
});

test("waits for a worker and prints its terminal result", async () => {
  const delegation = createFakeDelegation();
  const lines = [];
  await handleWorkerCommand({ input: "/workers wait task-123", delegation, write: line => lines.push(line) });
  assert.deepEqual(delegation.calls, [["wait", "task-123"]]);
  assert.match(lines.join("\n"), /completed/);
});

test("cancels a worker and explains cooperative cancellation", async () => {
  const delegation = createFakeDelegation();
  const lines = [];
  await handleWorkerCommand({ input: "/workers cancel task-123", delegation, write: line => lines.push(line) });
  assert.deepEqual(delegation.calls, [["cancel", "task-123"]]);
  assert.match(lines.join("\n"), /cancellation requested/i);
  assert.match(lines.join("\n"), /cooperative/i);
});

test("rejects malformed commands and unknown task IDs without calling controls", async () => {
  const delegation = createFakeDelegation();
  const lines = [];
  await handleWorkerCommand({ input: "/workers cancel", delegation, write: line => lines.push(line) });
  await handleWorkerCommand({ input: "/workers wait missing", delegation, write: line => lines.push(line) });
  assert.deepEqual(delegation.calls, []);
  assert.match(lines.join("\n"), /Usage/);
  assert.match(lines.join("\n"), /not found/i);
});

test("reports unavailable worker runtime clearly instead of pretending controls worked", async () => {
  const lines = [];
  const result = await handleWorkerCommand({ input: "/workers", delegation: null, write: line => lines.push(line) });
  assert.equal(result.handled, true);
  assert.match(lines.join("\n"), /not connected/i);
});

test("ignores non-worker commands", async () => {
  const lines = [];
  const result = await handleWorkerCommand({ input: "/context", delegation: createFakeDelegation(), write: line => lines.push(line) });
  assert.equal(result.handled, false);
  assert.equal(lines.length, 0);
});

test("starts a worker using the connected delegation runtime", async () => {
  const calls = [];
  const delegation = {
    executeTool: async (name, input) => {
      calls.push([name, input]);
      return { id: "worker-created", role: input.role, status: "running", createdAt: "2026-12-05T08:00:00Z" };
    },
    list: () => [], get: () => null, wait: async () => null, cancel: () => false
  };
  const lines = [];
  await handleWorkerCommand({
    input: "/workers start coding write_file notes.txt hello-world",
    delegation,
    write: line => lines.push(line)
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "worker_delegate");
  assert.equal(calls[0][1].role, "coding");
  assert.equal(calls[0][1].context.action, "write_file");
  assert.equal(calls[0][1].context.path, "notes.txt");
  assert.equal(calls[0][1].context.content, "hello-world");
  assert.match(lines.join("\\n"), /worker-created/);
});

test("rejects unsupported worker start actions", async () => {
  const calls = [];
  const delegation = { executeTool: async (...args) => calls.push(args), list: () => [], get: () => null, wait: async () => null, cancel: () => false };
  const lines = [];
  await handleWorkerCommand({ input: "/workers start research shell rm -rf .", delegation, write: line => lines.push(line) });
  assert.equal(calls.length, 0);
  assert.match(lines.join("\\n"), /Supported actions/);
});
