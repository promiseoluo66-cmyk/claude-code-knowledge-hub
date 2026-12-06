import test from "node:test";
import assert from "node:assert/strict";
import { createModelProviderBroker } from "../src/provider-broker.mjs";

const response = payload => ({
  ok: true,
  status: 200,
  json: async () => payload
});

test("Wekoya Router adapter uses its OpenAI-compatible endpoint and parent bearer key", async () => {
  let captured;
  const broker = createModelProviderBroker({
    provider: "wekoya",
    apiKey: "parent-wekoya-secret",
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return response({
        choices: [{ message: { content: "Wekoya DeepSeek worker response" }, finish_reason: "stop" }]
      });
    }
  });

  const result = await broker({
    role: "coding",
    taskId: "wekoya-deepseek",
    prompt: "Complete a safe mocked task",
    messages: [{ role: "user", content: "Return the strict JSON protocol." }]
  });

  assert.deepEqual(result, {
    content: [{ type: "text", text: "Wekoya DeepSeek worker response" }],
    stop_reason: "stop"
  });
  assert.equal(captured.url, "https://wekoya-api.wekoya.tech/v1/chat/completions");
  assert.equal(captured.options.headers.authorization, "Bearer parent-wekoya-secret");
  assert.equal(captured.options.headers["x-api-key"], undefined);
  const body = JSON.parse(captured.options.body);
  assert.equal(body.model, "deepseek-v4-flash");
  assert.equal(body.stream, false);
  assert.equal(body.max_tokens, 4096);
  assert.equal(body.messages[0].role, "system");
  assert.equal(body.messages[1].role, "user");
});

test("Wekoya adapter rejects malformed chat-completion responses safely", async () => {
  const broker = createModelProviderBroker({
    provider: "wekoya",
    apiKey: "parent-secret",
    fetchImpl: async () => response({ choices: [] })
  });
  await assert.rejects(
    () => broker({ role: "research", prompt: "Inspect safely." }),
    /invalid chat completion response/i
  );
});

test("Wekoya adapter does not expose its credential to worker payloads", async () => {
  let capturedBody;
  const broker = createModelProviderBroker({
    provider: "wekoya",
    apiKey: "parent-only-secret",
    fetchImpl: async (_url, options) => {
      capturedBody = options.body;
      return response({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
    }
  });
  await broker({ role: "research", prompt: "Read a public file." });
  assert.equal(capturedBody.includes("parent-only-secret"), false);
});

test("Wekoya non-streaming request timeout is capped at the documented 25 seconds", () => {
  assert.throws(
    () => createModelProviderBroker({ provider: "wekoya", apiKey: "parent-secret", timeoutMs: 25001 }),
    /cannot use a timeout above 25,000 ms/i
  );
});

test("Wekoya adapter requires the documented /v1 base path", () => {
  assert.throws(
    () => createModelProviderBroker({
      provider: "wekoya",
      apiKey: "parent-secret",
      baseUrl: "https://wekoya-api.wekoya.tech"
    }),
    /official HTTPS \/v1 endpoint/i
  );
});
