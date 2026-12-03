import fs from "node:fs/promises";
import path from "node:path";

const MAX_SERVERS = 8;
const MAX_TOOLS = 100;
const MAX_RESULT_CHARS = 50000;

function withTimeout(promise, milliseconds, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + " timed out after " + milliseconds + " ms.")), milliseconds);
    })
  ]).finally(() => clearTimeout(timer));
}

function assertInside(root, candidate) {
  const resolved = path.resolve(candidate);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error("MCP server path is outside the selected workspace.");
  }
  return resolved;
}

async function loadConfig(root) {
  const configPath = path.join(root, ".agent", "mcp-servers.json");
  let raw;
  try {
    const realConfigPath = await fs.realpath(configPath);
    if (realConfigPath !== root && !realConfigPath.startsWith(root + path.sep)) {
      throw new Error("MCP configuration symlink resolves outside the workspace.");
    }
    raw = await fs.readFile(realConfigPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return { servers: {} };
    throw error;
  }
  if (raw.length > 65536) throw new Error("MCP configuration exceeds 64 KB.");
  const config = JSON.parse(raw);
  if (!config || typeof config.servers !== "object" || Array.isArray(config.servers)) {
    throw new Error("MCP configuration must contain a servers object.");
  }
  const entries = Object.entries(config.servers);
  if (entries.length > MAX_SERVERS) throw new Error("MCP configuration exceeds the server limit.");
  return config;
}

export function resolveEnvironment(serverEnv = {}) {
  const inheritedNames = ["PATH", "HOME", "USERPROFILE", "TMP", "TEMP", "TMPDIR", "SystemRoot", "WINDIR", "LANG", "LC_ALL"];
  const env = Object.fromEntries(inheritedNames.filter(name => process.env[name]).map(name => [name, process.env[name]]));
  for (const [key, rawValue] of Object.entries(serverEnv)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof rawValue !== "string") {
      throw new Error("Invalid MCP environment variable mapping.");
    }
    const match = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(rawValue);
    if (match) {
      const value = process.env[match[1]];
      if (!value) throw new Error("Required environment variable " + match[1] + " is not set.");
      env[key] = value;
    } else {
      if (/TOKEN|KEY|SECRET|PASSWORD/i.test(key)) throw new Error("Sensitive MCP environment values must reference an environment variable.");
      if (rawValue.length > 4096 || /[\r\n]/.test(rawValue)) throw new Error("Invalid MCP environment value.");
      env[key] = rawValue;
    }
  }
  return env;
}

export async function createMcpManager({ workspaceRoot, approve, onNotice = () => {} }) {
  const root = await fs.realpath(workspaceRoot);
  const config = await loadConfig(root);
  const connections = new Map();
  const tools = [];
  let closed = false;

  for (const [serverName, serverConfig] of Object.entries(config.servers)) {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(serverName)) {
      onNotice("Skipped MCP server with invalid name: " + serverName);
      continue;
    }
    if (!serverConfig || serverConfig.transport !== "stdio" || typeof serverConfig.command !== "string" || !serverConfig.command.trim()) {
      onNotice("Skipped MCP server " + serverName + ": only configured stdio servers are supported.");
      continue;
    }
    if (serverConfig.env !== undefined && (!serverConfig.env || typeof serverConfig.env !== "object" || Array.isArray(serverConfig.env))) {
      onNotice("Skipped MCP server " + serverName + ": env must be an object.");
      continue;
    }
    if (serverConfig.args !== undefined && (!Array.isArray(serverConfig.args) || serverConfig.args.length > 100 || serverConfig.args.some(arg => typeof arg !== "string" || arg.length > 4096))) {
      onNotice("Skipped MCP server " + serverName + ": args must be an array of strings.");
      continue;
    }
    const operation = "START MCP SERVER " + serverName + ": " + serverConfig.command + " " + (serverConfig.args || []).join(" ");
    const approval = typeof approve === "function"
      ? await approve(operation)
      : { approved: false, reason: "Interactive approval is required." };
    if (!approval?.approved) {
      onNotice("MCP server " + serverName + " was not started: " + (approval?.reason || "not approved"));
      continue;
    }

    let client;
    let transport;
    try {
      const { Client } = await import("@modelcontextprotocol/client");
      const { StdioClientTransport } = await import("@modelcontextprotocol/client/stdio");
      const cwd = await fs.realpath(assertInside(root, path.resolve(root, serverConfig.cwd || ".")));
      if (cwd !== root && !cwd.startsWith(root + path.sep)) throw new Error("MCP server working directory resolves outside the workspace.");
      client = new Client({ name: "rapid-agent", version: "0.1.0" });
      transport = new StdioClientTransport({
        command: serverConfig.command,
        args: serverConfig.args || [],
        cwd,
        env: resolveEnvironment(serverConfig.env),
        stderr: "inherit",
        maxBufferSize: 10 * 1024 * 1024
      });
      await withTimeout(client.connect(transport), 5000, "MCP server initialization");
      const response = await withTimeout(client.listTools(), 5000, "MCP tools/list");
      connections.set(serverName, { client, transport, toolNames: new Set() });
      for (const tool of response.tools || []) {
        if (tools.length >= MAX_TOOLS) break;
        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(tool.name)) continue;
        const exposedName = "mcp__" + serverName + "__" + tool.name;
        connections.get(serverName).toolNames.add(tool.name);
        tools.push({
          name: exposedName,
          description: "[MCP " + serverName + "] " + (tool.description || tool.name),
          input_schema: tool.inputSchema || { type: "object", properties: {}, required: [] }
        });
      }
      onNotice("Connected MCP server " + serverName + " (" + (response.tools || []).length + " advertised tool(s)).");
    } catch (error) {
      try { if (client) await withTimeout(client.close(), 1000, "MCP client cleanup"); } catch {}
      try { if (transport) await withTimeout(transport.close(), 1000, "MCP transport cleanup"); } catch {}
      onNotice("MCP server " + serverName + " failed to connect: " + error.message);
    }
  }

  return {
    toolDefinitions: tools,
    async executeTool(exposedName, input) {
      if (closed) throw new Error("MCP manager is closed.");
      const match = /^mcp__([a-zA-Z0-9_-]+)__(.+)$/.exec(exposedName);
      if (!match) throw new Error("Invalid MCP tool name.");
      const [, serverName, toolName] = match;
      const connection = connections.get(serverName);
      if (!connection || !connection.toolNames.has(toolName)) throw new Error("MCP tool is not connected or not registered.");
      const approval = typeof approve === "function"
        ? await approve("CALL MCP TOOL " + serverName + "/" + toolName)
        : { approved: false, reason: "Interactive approval is required." };
      if (!approval?.approved) return approval;
      let result;
      try {
        result = await withTimeout(connection.client.callTool({ name: toolName, arguments: input || {} }), 8000, "MCP tool call");
      } catch (error) {
        if (/timed out/i.test(error.message)) {
          connections.delete(serverName);
          try { await withTimeout(connection.client.close(), 1000, "MCP timeout cleanup"); } catch {}
          try { await withTimeout(connection.transport.close(), 1000, "MCP timeout transport cleanup"); } catch {}
          throw new Error("MCP tool call timed out; the unresponsive server connection was closed. Reconnect it before using its tools again.");
        }
        throw error;
      }
      const content = (result.content || []).map(block => {
        if (block.type === "text") return block.text;
        return "[MCP content: " + block.type + "]";
      }).join("\n").slice(0, MAX_RESULT_CHARS);
      return result.isError
        ? { error: true, content }
        : { content, structuredContent: result.structuredContent };
    },
    async close() {
      if (closed) return;
      closed = true;
      await Promise.allSettled([...connections.values()].map(async connection => {
        try { await withTimeout(connection.client.close(), 2000, "MCP client shutdown"); } catch {}
        try { await withTimeout(connection.transport.close(), 2000, "MCP transport shutdown"); } catch {}
      }));
    }
  };
}
