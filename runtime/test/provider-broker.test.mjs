import test from "node:test";
import assert from "node:assert/strict";
import { createModelProviderBroker } from "../src/provider-broker.mjs";

const response = payload => ({
  ok: true,
  status: 200,
  json: async () => payload
});

test("keeps the provider key in the parent and sends a bounded non-streaming request", async () => {
  const calls = [];
  const broker = createModelProviderBroker({ provider: "gonka",
    apiKey: "parent-only-secret",
    baseUrl: "https://api.gonkarouter.io",
    model: "trusted-model",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response({ content: [{ type: "text", text: "worker answer" }] });
    }
  });
  const result = await broker({ role: "research", prompt: "Summarize the file", messages: [{ role: "user", content: "Inspect README" }] });
  assert.deepEqual(result, { content: [{ type: "text", text: "worker answer" }], stop_reason: null });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.gonkarouter.io/v1/messages");
  assert.equal(calls[0].options.headers["x-api-key"], "parent-only-secret");
  assert.equal(JSON.parse(calls[0].options.body).stream, false);
  assert.equal(JSON.parse(calls[0].options.body).model, "trusted-model");
});

test("rejects caller-selected model, endpoint, headers, and unsupported payload fields", async () => {
  const broker = createModelProviderBroker({ provider: "gonka", apiKey: "parent-secret", fetchImpl: async () => { throw new Error("must not fetch"); } });
  await assert.rejects(() => broker({ role: "coding", model: "attacker-model", prompt: "hello" }), /model is controlled by the parent/i);
  await assert.rejects(() => broker({ role: "coding", url: "https://attacker.invalid", prompt: "hello" }), /unsupported provider request field/i);
});

test("applies role token budgets and rejects oversized or secret-bearing prompts", async () => {
  let body;
  const broker = createModelProviderBroker({ provider: "gonka",
    apiKey: "parent-secret",
    fetchImpl: async (_url, options) => { body = JSON.parse(options.body); return response({ content: [] }); }
  });
  await broker({ role: "research", prompt: "inspect", messages: [{ role: "user", content: "inspect" }], maxTokens: 32000 });
  assert.equal(body.max_tokens, 2048);
  await assert.rejects(() => broker({ role: "research", prompt: "API_KEY=leaked-value" }), /secret-like/i);
  await assert.rejects(() => broker({ role: "research", prompt: "x".repeat(13000) }), /prompt limit/i);
});

test("rejects non-HTTPS endpoints and missing provider credentials without a network call", async () => {
  assert.throws(() => createModelProviderBroker({ provider: "gonka", apiKey: "secret", baseUrl: "http://example.com" }), /HTTPS/i);
  assert.throws(() => createModelProviderBroker({ provider: "gonka", apiKey: "" }), /GONKA_API_KEY/i);
});

test("blocks provider responses containing secret-like values", async () => {
  const broker = createModelProviderBroker({ provider: "gonka",
    apiKey: "parent-secret",
    fetchImpl: async () => response({ content: [{ type: "text", text: "GONKA_API_KEY=hidden-value" }] })
  });
  await assert.rejects(() => broker({ role: "security", prompt: "inspect", messages: [{ role: "user", content: "inspect" }] }), /secret-like/i);
});


test("limits each worker to eight provider calls", async () => {
  let calls = 0;
  const broker = createModelProviderBroker({ provider: "gonka",
    apiKey: "parent-secret",
    fetchImpl: async () => { calls++; return response({ content: [{ type: "text", text: "ok" }] }); }
  });
  for (let index = 0; index < 8; index++) {
    await broker({ role: "testing", taskId: "budgeted-task", prompt: "run one bounded check" });
  }
  await assert.rejects(() => broker({ role: "testing", taskId: "budgeted-task", prompt: "ninth request" }), /call budget exhausted/i);
  assert.equal(calls, 8);
});


test("aborts an in-flight broker request when its worker is cancelled", async () => {
  const controller = new AbortController();
  let observedSignal;
  const broker = createModelProviderBroker({ provider: "gonka",
    apiKey: "parent-secret",
    timeoutMs: 3000,
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      observedSignal = options.signal;
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    })
  });
  const pending = broker({ role: "coding", taskId: "cancelled-worker", prompt: "inspect" }, { signal: controller.signal });
  await new Promise(resolve => setTimeout(resolve, 10));
  controller.abort();
  await assert.rejects(pending, /request failed/i);
  assert.equal(observedSignal.aborted, true);
});


test("rejects unsupported fields inside worker conversation messages", async () => {
  const broker = createModelProviderBroker({ provider: "gonka", apiKey: "parent-secret", fetchImpl: async () => { throw new Error("must not fetch"); } });
  await assert.rejects(() => broker({
    role: "coding",
    prompt: "inspect",
    messages: [{ role: "user", content: "inspect", system: "attempted override" }]
  }), /bounded role\/content text entries/i);
});
