import test from "node:test";
import assert from "node:assert/strict";
import { compactConversation } from "../src/context.mjs";

test("explicit compaction uses Wekoya Chat Completions and preserves recent turns", async () => {
  const messages = [];
  for (let i = 0; i < 16; i++) messages.push({ role: i % 2 ? "assistant" : "user", content: "Turn " + i + " details ".repeat(30) });
  let request;
  const result = await compactConversation({
    messages,
    apiKey: "test-key",
    fetchImpl: async (url, options) => {
      request = { url, body: JSON.parse(options.body), headers: options.headers };
      return new Response(JSON.stringify({ choices: [{ message: { content: "Keep goals, decisions, verified progress, and next task." } }] }), { status: 200 });
    }
  });
  assert.equal(request.url, "https://wekoya-api.wekoya.tech/v1/chat/completions");
  assert.equal(request.headers.authorization, "Bearer test-key");
  assert.equal(request.body.stream, false);
  assert.equal(request.body.messages[0].role, "system");
  assert.equal(result.messages[0].role, "user");
  assert.match(result.messages[0].content, /Conversation memory summary/);
  assert.equal(result.retainedMessages, 8);
  assert.equal(result.summarizedMessages, 8);
  assert.equal(result.messages.length, 10);
  assert.ok(result.afterTokens < result.beforeTokens);
});

test("compaction refuses to run without a Wekoya key or sufficient history", async () => {
  await assert.rejects(() => compactConversation({ messages: [], apiKey: "" }), /WEKOYA_API_KEY is not set/);
  await assert.rejects(() => compactConversation({ messages: [{ role: "user", content: "short" }], apiKey: "test" }), /not enough conversation history/);
});
