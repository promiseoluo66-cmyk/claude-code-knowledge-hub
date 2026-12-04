import test from "node:test";
import assert from "node:assert/strict";
import { runAgent } from "../src/agent.mjs";

const keyName = "GONKA_API_KEY";

async function withTestKey(callback) {
  const previous = process.env[keyName];
  process.env[keyName] = "stream-test-key";
  try { return await callback(); }
  finally {
    if (previous === undefined) delete process.env[keyName];
    else process.env[keyName] = previous;
  }
}

function eventStream(events) {
  const body = events.map(event => "data: " + (typeof event === "string" ? event : JSON.stringify(event)) + "\n\n").join("");
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

const toolStart = {
  type: "content_block_start",
  index: 0,
  content_block: { type: "tool_use", id: "partial-tool", name: "list_files" }
};

test("discarded streamed tool calls are never executed after an interrupted response", async () => {
  await withTestKey(async () => {
    let requests = 0;
    await assert.rejects(() => runAgent({
      prompt: "List files",
      fetchImpl: async () => {
        requests++;
        return eventStream([
          toolStart,
          { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"path":"."}' } }
        ]);
      }
    }), /interrupted before message_stop|incomplete content block/);
    assert.equal(requests, 1, "the agent must not make a follow-up request containing a partial tool result");
  });
});

test("malformed server-sent event JSON fails closed", async () => {
  await withTestKey(async () => {
    await assert.rejects(() => runAgent({
      prompt: "Do nothing",
      fetchImpl: async () => eventStream(["{not-json"])
    }), /malformed server-sent event JSON/);
  });
});

test("streamed tool input must decode to a JSON object", async () => {
  await withTestKey(async () => {
    await assert.rejects(() => runAgent({
      prompt: "List files",
      fetchImpl: async () => eventStream([
        toolStart,
        { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '["not","an","object"]' } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "tool_use" } },
        { type: "message_stop" }
      ])
    }), /not a JSON object/);
  });
});

test("stream reader failures propagate without retrying a partial tool call", async () => {
  await withTestKey(async () => {
    let requests = 0;
    const brokenBody = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("data: " + JSON.stringify(toolStart) + "\n\n"));
        controller.error(new Error("simulated provider disconnect"));
      }
    });
    await assert.rejects(() => runAgent({
      prompt: "List files",
      fetchImpl: async () => {
        requests++;
        return new Response(brokenBody, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
    }), /simulated provider disconnect/);
    assert.equal(requests, 1);
  });
});

test("a complete streamed tool call is parsed before the next model turn", async () => {
  await withTestKey(async () => {
    let requests = 0;
    const result = await runAgent({
      prompt: "List the workspace",
      fetchImpl: async () => {
        requests++;
        if (requests === 1) {
          return eventStream([
            toolStart,
            { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"path":"."}' } },
            { type: "content_block_stop", index: 0 },
            { type: "message_delta", delta: { stop_reason: "tool_use" } },
            { type: "message_stop" }
          ]);
        }
        return new Response(JSON.stringify({
          content: [{ type: "text", text: "Workspace listed." }],
          stop_reason: "end_turn"
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    assert.equal(requests, 2);
    assert.equal(result.text, "Workspace listed.");
    assert.equal(result.turns, 2);
    assert.ok(result.messages.some(message =>
      message.role === "user" &&
      Array.isArray(message.content) &&
      message.content.some(item => item.type === "tool_result" && item.tool_use_id === "partial-tool")
    ));
  });
});
