import test from "node:test";
import assert from "node:assert/strict";
import { WorkerManager } from "../src/worker-manager.mjs";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test("creates workers with unique IDs, roles, and isolated task contexts", async () => {
  const seen = [];
  const manager = new WorkerManager({
    runner: async ({ task, context }) => {
      seen.push({ task, context });
      context.nested.value = "worker changed";
      return { summary: "done" };
    }
  });
  const original = { nested: { value: "parent" } };
  const first = manager.spawn({ role: "research", prompt: "Research API", context: original });
  const second = manager.spawn({ role: "testing", prompt: "Test API", context: original });
  assert.notEqual(first.id, second.id);
  assert.equal(first.role, "research");
  await Promise.all([manager.wait(first.id), manager.wait(second.id)]);
  assert.equal(original.nested.value, "parent");
  assert.equal(seen[0].context.nested.value, "worker changed");
  assert.equal(manager.get(first.id).status, "completed");
  assert.deepEqual(manager.get(first.id).result, { summary: "done" });
});

test("enforces concurrency limit and starts queued work when a slot opens", async () => {
  const gates = [deferred(), deferred(), deferred()];
  let active = 0;
  let peak = 0;
  let started = 0;
  const manager = new WorkerManager({
    maxConcurrency: 2,
    runner: async () => {
      const index = started++;
      active++;
      peak = Math.max(peak, active);
      await gates[index].promise;
      active--;
      return index;
    }
  });
  const tasks = [0, 1, 2].map(n => manager.spawn({ role: "coding", prompt: "task " + n }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started, 2);
  assert.equal(manager.get(tasks[2].id).status, "queued");
  gates[0].resolve();
  await manager.wait(tasks[0].id);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(started, 3);
  gates[1].resolve();
  gates[2].resolve();
  await Promise.all(tasks.map(task => manager.wait(task.id)));
  assert.equal(peak, 2);
});

test("cancels queued workers without invoking the runner", async () => {
  let calls = 0;
  const gate = deferred();
  const manager = new WorkerManager({
    maxConcurrency: 1,
    runner: async () => { calls++; await gate.promise; }
  });
  const running = manager.spawn({ role: "coding", prompt: "running" });
  const queued = manager.spawn({ role: "testing", prompt: "queued" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(manager.cancel(queued.id), true);
  assert.equal(manager.get(queued.id).status, "cancelled");
  gate.resolve();
  await Promise.all([manager.wait(running.id), manager.wait(queued.id)]);
  assert.equal(calls, 1);
});

test("signals cancellation to running workers and records cancelled status", async () => {
  const manager = new WorkerManager({
    runner: ({ signal }) => new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("cancelled");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    })
  });
  const task = manager.spawn({ role: "security", prompt: "check safety" });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(manager.cancel(task.id), true);
  const final = await manager.wait(task.id);
  assert.equal(final.status, "cancelled");
  assert.equal(final.error, null);
});

test("captures worker failures and rejects invalid roles or empty prompts", async () => {
  const manager = new WorkerManager({ runner: async () => { throw new Error("worker failed"); } });
  assert.throws(() => manager.spawn({ role: "unknown", prompt: "x" }), /Unsupported worker role/);
  assert.throws(() => manager.spawn({ role: "research", prompt: " " }), /prompt is required/);
  const task = manager.spawn({ role: "research", prompt: "fail safely" });
  const final = await manager.wait(task.id);
  assert.equal(final.status, "failed");
  assert.equal(final.error, "worker failed");
});

test("rejects non-serializable context and unknown task IDs safely", () => {
  const manager = new WorkerManager({ runner: async () => null });
  assert.throws(() => manager.spawn({ role: "research", prompt: "x", context: { fn() {} } }), /JSON-serializable/);
  assert.equal(manager.get("missing"), null);
  assert.equal(manager.cancel("missing"), false);
});
