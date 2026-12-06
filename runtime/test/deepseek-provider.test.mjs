import test from "node:test";
import assert from "node:assert/strict";
import { createModelProviderBroker } from "../src/provider-broker.mjs";

const response = payload => ({
  ok: true,
  status: 200,
  json: async () => payload
});

test("DeepSeek direct adapter uses its documented chat endpoint and bearer auth", async () => {
  let captured;
  const broker = createModelProviderBroker({
    provider: "deepseek",
    apiKey: "parent-deepseek-secret",
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return response({
        choices: [{ message: { content: "DeepSeek worker response" }, finish_reason: "stop" }]
      });
    }
  });

  const result = await broker({
    role: "coding",
    taskId: "direct-deepseek",
    prompt: "Complete a safe mocked task",
    messages: [{ role: "user", content: "Return the strict JSON protocol." }]
  });

  assert.deepEqual(result, {
    content: [{ type: "text", text: "DeepSeek worker response" }],
    stop_reason: "stop"
  });
  assert.equal(captured.url, "https://api.deepseek.com/chat/completions");
  assert.equal(captured.options.headers.authorization, "Bearer parent-deepseek-secret");
  assert.equal(captured.options.headers["x-api-key"], undefined);
  const body = JSON.parse(captured.options.body);
  assert.equal(body.model, "deepseek-flash");
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.messages[0].role, "system");
  assert.equal(body.messages[1].role, "user");
});

test("DeepSeek adapter rejects malformed chat-completion responses safely", async () => {
  const broker = createModelProviderBroker({
    provider: "deepseek",
    apiKey: "parent-secret",
    fetchImpl: async () => response({ choices: [] })
  });
  await assert.rejects(
    () => broker({ role: "research", prompt: "Inspect safely." }),
    /invalid chat completion response/i
  );
});

test("DeepSeek adapter does not expose its credential to worker payloads", async () => {
  let capturedBody;
  const broker = createModelProviderBroker({
    provider: "deepseek",
    apiKey: "parent-only-secret",
    fetchImpl: async (_url, options) => {
      capturedBody = options.body;
      return response({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
    }
  });
  await broker({ role: "research", prompt: "Read a public file." });
  assert.equal(capturedBody.includes("parent-only-secret"), false);
});
