import readline from "node:readline";

function send(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

const tools = [
  {
    name: "echo",
    description: "Return the supplied text for integration testing.",
    inputSchema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"]
    }
  },
  {
    name: "hang",
    description: "Intentionally never responds, for timeout recovery tests.",
    inputSchema: { type: "object", properties: {}, required: [] }
  }
];

const input = readline.createInterface({ input: process.stdin });
input.on("line", line => {
  let request;
  try { request = JSON.parse(line); }
  catch { return; }
  if (request.id === undefined) return;
  if (request.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: request.id,
      result: {
        protocolVersion: request.params?.protocolVersion || "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "rapid-agent-test-mcp", version: "1.0.0" }
      }
    });
  } else if (request.method === "tools/list") {
    send({ jsonrpc: "2.0", id: request.id, result: { tools } });
  } else if (request.method === "tools/call") {
    if (request.params?.name === "hang") continue;
    const text = String(request.params?.arguments?.text || "");
    send({
      jsonrpc: "2.0",
      id: request.id,
      result: { content: [{ type: "text", text: "echo:" + text }] }
    });
  } else if (request.method === "ping") {
    send({ jsonrpc: "2.0", id: request.id, result: {} });
  } else {
    send({
      jsonrpc: "2.0",
      id: request.id,
      error: { code: -32601, message: "Method not found" }
    });
  }
});
