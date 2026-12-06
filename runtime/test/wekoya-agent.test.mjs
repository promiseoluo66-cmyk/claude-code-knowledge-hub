import test from "node:test";
import assert from "node:assert/strict";
import { runAgent } from "../src/agent.mjs";
import { normalizeSettings, applySettingsToEnvironment } from "../src/settings.mjs";

test("main agent uses Wekoya Chat Completions and safely completes a tool cycle", async () => {
  const previous = {
    key: process.env.WEKOYA_API_KEY,
    base: process.env.WEKOYA_BASE_URL,
    model: process.env.WEKOYA_MODEL
  };
  process.env.WEKOYA_API_KEY = "test-wekoya-key";
  process.env.WEKOYA_BASE_URL = "https://wekoya-api.wekoya.tech/v1";
  process.env.WEKOYA_MODEL = "deepseek-v4-flash";
  const requests = [];
  const replies = [
    { choices: [{ message: { role: "assistant", content: null, tool_calls: [{
      id: "call_list_1",
      type: "function",
      function: { name: "list_files", arguments: "{\"path\":\".\"}" }
    }] }, finish_reason: "tool_calls" }] },
    { choices: [{ message: { role: "assistant", content: "I inspected the workspace." }, finish_reason: "stop" }] }
  ];
  try {
    const result = await runAgent({
      prompt: "Inspect the project",
      fetchImpl: async (url, options) => {
        requests.push({ url, options, body: JSON.parse(options.body) });
        return new Response(JSON.stringify(replies.shift()), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    assert.equal(result.text, "I inspected the workspace.");
    assert.equal(requests[0].url, "https://wekoya-api.wekoya.tech/v1/chat/completions");
    assert.equal(requests[0].options.headers.authorization, "Bearer test-wekoya-key");
    assert.equal(requests[0].body.model, "deepseek-v4-flash");
    assert.equal(requests[0].body.tools[0].type, "function");
    assert.equal(requests[0].body.tools[0].function.name, "list_files");
    const secondMessages = requests[1].body.messages;
    assert.equal(secondMessages.at(-2).tool_calls[0].id, "call_list_1");
    assert.equal(secondMessages.at(-1).role, "tool");
    assert.equal(secondMessages.at(-1).tool_call_id, "call_list_1");
    assert.equal(result.turns, 2);
  } finally {
    for (const [name, value] of [["WEKOYA_API_KEY", previous.key], ["WEKOYA_BASE_URL", previous.base], ["WEKOYA_MODEL", previous.model]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("main agent rejects malformed Wekoya tool arguments before executing a tool", async () => {
  const previous = process.env.WEKOYA_API_KEY;
  process.env.WEKOYA_API_KEY = "test-wekoya-key";
  try {
    await assert.rejects(() => runAgent({
      prompt: "Inspect",
      fetchImpl: async () => new Response(JSON.stringify({
        choices: [{ message: { role: "assistant", tool_calls: [{
          id: "bad_call",
          type: "function",
          function: { name: "list_files", arguments: "{not-json" }
        }] }, finish_reason: "tool_calls" }]
      }), { status: 200 })
    }), /tool arguments.*JSON/i);
  } finally {
    if (previous === undefined) delete process.env.WEKOYA_API_KEY;
    else process.env.WEKOYA_API_KEY = previous;
  }
});

test("portable settings default to Wekoya and apply only Wekoya environment values", () => {
  const settings = normalizeSettings();
  assert.equal(settings.model, "deepseek-v4-flash");
  assert.equal(settings.baseUrl, "https://wekoya-api.wekoya.tech/v1");
  const environment = {};
  applySettingsToEnvironment(settings, environment);
  assert.equal(environment.WEKOYA_MODEL, "deepseek-v4-flash");
  assert.equal(environment.WEKOYA_BASE_URL, "https://wekoya-api.wekoya.tech/v1");
  assert.equal(environment.WEKOYA_API_KEY, undefined);
});
