import fs from "node:fs/promises";
import path from "node:path";

const MAX_CONTENT_BYTES = 64 * 1024;
process.channel?.ref();
const ROLE_CAPABILITIES = Object.freeze({
  research: ["workspace_read"],
  security: ["workspace_read"],
  testing: ["workspace_read"],
  coding: ["workspace_read", "workspace_write"]
});

function assertAllowed(role, permissions, capability) {
  if (!ROLE_CAPABILITIES[role]?.includes(capability) || !permissions.includes(capability)) {
    throw new Error("Permission denied: " + capability + " is not available to the " + role + " role.");
  }
}

async function safeTarget(root, relative, { write = false } = {}) {
  if (typeof relative !== "string" || !relative || path.isAbsolute(relative)) throw new Error("Workspace path must be relative.");
  const target = path.resolve(root, relative);
  if (target !== root && !target.startsWith(root + path.sep)) throw new Error("Path escapes the assigned workspace.");
  const relativePath = path.relative(root, target);
  if (relativePath.split(path.sep).some(part =>
    /^\.env(?:\..*)?$|^\.ssh$|^\.aws$|^\.netrc$|^\.npmrc$|^id_(?:rsa|ed25519)$|^credentials(?:\..*)?$|^secrets?(?:\..*)?$|\.(?:pem|key)$/i.test(part)
  )) throw new Error("Sensitive file access is blocked for worker processes.");
  const parts = path.relative(root, target).split(path.sep).filter(Boolean);
  let current = root;
  for (const part of parts) {
    current = path.join(current, part);
    try {
      const info = await fs.lstat(current);
      if (info.isSymbolicLink()) throw new Error("Symbolic links are not allowed in worker paths.");
      if (write && current !== target && !info.isDirectory()) throw new Error("Parent path is not a directory.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (write && current !== target) await fs.mkdir(current, { mode: 0o700 });
    }
  }
  return target;
}

async function run(payload) {
  const { task, context, workspace, permissions } = payload;
  if (!task || !ROLE_CAPABILITIES[task.role] || !Array.isArray(permissions)) throw new Error("Invalid worker task envelope.");
  for (const permission of permissions) assertAllowed(task.role, permissions, permission);
  const action = context?.action;
  if (action === "model_call") {
    assertAllowed(task.role, permissions, "workspace_read");
    const result = await requestProviderModel({
      prompt: typeof context.prompt === "string" ? context.prompt : task.prompt,
      ...(context.messages !== undefined ? { messages: context.messages } : {}),
      ...(context.maxTokens !== undefined ? { maxTokens: context.maxTokens } : {})
    });
    return { content: result.content, stop_reason: result.stop_reason, environmentContainsSensitiveNames: Object.keys(process.env).some(key => /API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(key)) };
  }
  if (action === "identity") {
    assertAllowed(task.role, permissions, "workspace_read");
    return {
      pid: process.pid,
      environmentContainsSensitiveNames: Object.keys(process.env).some(key => /API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(key)),
      prompt: task.prompt
    };
  }
  if (action === "hang") return await new Promise(() => {});
  if (action === "crash") process.exit(23);
  if (action === "read_file") {
    assertAllowed(task.role, permissions, "workspace_read");
    const target = await safeTarget(workspace, context.path);
    const content = await fs.readFile(target, "utf8");
    if (Buffer.byteLength(content, "utf8") > MAX_CONTENT_BYTES) throw new Error("File exceeds the 64 KB worker read limit.");
    return { path: context.path, content };
  }
  if (action === "write_file") {
    assertAllowed(task.role, permissions, "workspace_write");
    if (typeof context.content !== "string" || Buffer.byteLength(context.content, "utf8") > MAX_CONTENT_BYTES) {
      throw new Error("Worker file content must be text no larger than 64 KB.");
    }
    const target = await safeTarget(workspace, context.path, { write: true });
    await fs.writeFile(target, context.content, { flag: "wx", mode: 0o600 });
    return { written: context.path };
  }
  if (action === "list_files") {
    assertAllowed(task.role, permissions, "workspace_read");
    const directory = await safeTarget(workspace, context.path || ".");
    const entries = await fs.readdir(directory, { withFileTypes: true });
    return { entries: entries.slice(0, 200).map(entry => ({ name: entry.name, type: entry.isDirectory() ? "directory" : "file" })) };
  }
  throw new Error("Unsupported worker action. No arbitrary shell or network action is available.");
}

let requestSequence = 0;
const providerWaiters = new Map();
let runStarted = false;

function requestProviderModel(input) {
  if (!process.send || !process.connected) return Promise.reject(new Error("Parent provider broker is unavailable."));
  const requestId = "provider-" + (++requestSequence);
  return new Promise((resolve, reject) => {
    providerWaiters.set(requestId, { resolve, reject });
    process.send({ type: "provider_request", requestId, input }, error => {
      if (error) {
        providerWaiters.delete(requestId);
        reject(new Error("Could not request a provider response."));
      }
    });
  });
}

process.on("message", async message => {
  if (message?.type === "provider_response") {
    const waiter = providerWaiters.get(message.requestId);
    if (!waiter) return;
    providerWaiters.delete(message.requestId);
    if (message.error) waiter.reject(new Error(String(message.error).slice(0, 500)));
    else waiter.resolve(message.result);
    return;
  }
  if (runStarted) return;
  runStarted = true;
  if (!message || message.type !== "run" || !message.payload) {
    if (process.send) process.send({ type: "error", error: "Invalid worker IPC request." });
    process.disconnect();
    return;
  }
  try {
    const result = await run(message.payload);
    if (process.send) process.send({ type: "result", result }, () => process.disconnect());
  } catch (error) {
    for (const waiter of providerWaiters.values()) waiter.reject(new Error("Worker stopped."));
    providerWaiters.clear();
    if (process.send) process.send({ type: "error", error: error.message }, () => process.disconnect());
  }
});
