import test from "node:test";
import assert from "node:assert/strict";
import { runAgent } from "../src/agent.mjs";

async function withTestKey(callback) {
  const previous = process.env.WEKOYA_API_KEY;
  process.env.WEKOYA_API_KEY = "stream-test-key";
  try { return await callback(); }
  finally {
    if (previous === undefined) delete process.env.WEKOYA_API_KEY;
    else process.env.WEKOYA_API_KEY = previous;
  }
}

function eventStream(events, includeDone = true) {
  const body = events.map(event => "data: " + (typeof event === "string" ? event : JSON.stringify(event)) + "\n\n").join("") + (includeDone ? "data: [DONE]\n\n" : "");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

test("discards streamed partial tool calls when the Wekoya response is interrupted", async () => {
  await withTestKey(async () => {
    let requests = 0;
    await assert.rejects(() => runAgent({
      prompt: "List files",
      fetchImpl: async () => {
        requests++;
        return eventStream([{ choices: [{ delta: { tool_calls: [{ index: 0, id: "partial", type: "function", function: { name: "list_files", arguments: "{\"path\":\".\"}" } }] } }] }], false);
      }
    }), /interrupted before \[DONE\]/);
    assert.equal(requests, 1);
  });
});

test("malformed Wekoya server-sent event JSON fails closed", async () => {
  await withTestKey(async () => {
    await assert.rejects(() => runAgent({
      prompt: "Do nothing",
      fetchImpl: async () => eventStream(["{not-json"])
    }), /malformed server-sent event JSON/);
  });
});

test("streamed Wekoya tool arguments must decode to a JSON object", async () => {
  await withTestKey(async () => {
    await assert.rejects(() => runAgent({
      prompt: "List files",
      fetchImpl: async () => eventStream([
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "bad", type: "function", function: { name: "list_files", arguments: "[\"not\",\"an\",\"object\"]" } }] } }] }
      ])
    }), /must be a JSON object/);
  });
});

test("a complete Wekoya streamed tool call is parsed before the next model turn", async () => {
  await withTestKey(async () => {
    let requests = 0;
    const result = await runAgent({
      prompt: "List the workspace",
      fetchImpl: async () => {
        requests++;
        if (requests === 1) return eventStream([
          { choices: [{ delta: { tool_calls: [{ index: 0, id: "call-1", type: "function", function: { name: "list_files", arguments: "{\"path\":\".\"}" } }] } }] },
          { choices: [{ finish_reason: "tool_calls", delta: {} }] }
        ]);
        return new Response(JSON.stringify({ choices: [{ message: { content: "Workspace listed." }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    assert.equal(requests, 2);
    assert.equal(result.text, "Workspace listed.");
    assert.equal(result.turns, 2);
    assert.ok(result.messages.some(message => message.role === "user" && Array.isArray(message.content) && message.content.some(item => item.type === "tool_result" && item.tool_use_id === "call-1")));
  });
});
