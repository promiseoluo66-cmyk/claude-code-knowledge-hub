import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const CHILD_ENTRY = fileURLToPath(new URL("./worker-process-child.mjs", import.meta.url));
const SAFE_ENV = new Set(["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "WINDIR", "LANG", "LC_ALL", "CI", "NODE_ENV"]);
const MAX_MESSAGE_BYTES = 128 * 1024;
const ROLE_CAPABILITIES = Object.freeze({
  research: ["workspace_read"],
  security: ["workspace_read"],
  testing: ["workspace_read"],
  coding: ["workspace_read", "workspace_write"]
});

function safeEnvironment(source) {
  const result = {};
  for (const [key, value] of Object.entries(source || {})) {
    if (SAFE_ENV.has(key) && typeof value === "string") result[key] = value;
  }
  return result;
}

function byteSize(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function assertNoSecrets(value, location = "context") {
  if (typeof value === "string") {
    const patterns = [
      /(?:api[_-]?key|access[_-]?token|secret|password|authorization)\s*[:=]\s*[^\s,;]+/i,
      /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
      /\bsk-[A-Za-z0-9_-]{20,}\b/,
      /\bBearer\s+[A-Za-z0-9._~-]{16,}/i,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/
    ];
    if (patterns.some(pattern => pattern.test(value))) throw new Error("Worker " + location + " contains a secret-like value.");
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, item] of Object.entries(value)) {
    if (/(?:api[_-]?key|token|secret|password|credential|authorization|cookie|private[_-]?key)/i.test(key)) {
      throw new Error("Worker context contains a sensitive context field.");
    }
    assertNoSecrets(item, location + "." + key);
  }
}

export function assertWorkerInputSafe({ prompt = "", context = {} } = {}) {
  const text = String(prompt);
  if (text.length > 12000) throw new RangeError("Worker prompt exceeds the 12000 character limit.");
  assertNoSecrets(text, "prompt");
  assertNoSecrets(context);
}

export function createWorkerProcessExecutor({ maxRuntimeMs = 120000, killGraceMs = 500, providerBroker } = {}) {
  if (!Number.isInteger(maxRuntimeMs) || maxRuntimeMs < 100 || maxRuntimeMs > 30 * 60 * 1000) {
    throw new RangeError("maxRuntimeMs must be between 100 and 1800000.");
  }
  if (!Number.isInteger(killGraceMs) || killGraceMs < 10 || killGraceMs > 10000) {
    throw new RangeError("killGraceMs must be between 10 and 10000.");
  }

  return ({ task, context = {}, workspace, permissions = [], signal } = {}) => new Promise((resolve, reject) => {
    if (!task || !ROLE_CAPABILITIES[task.role]) return reject(new TypeError("Unsupported worker role."));
    if (typeof workspace !== "string" || !path.isAbsolute(workspace)) return reject(new TypeError("Worker requires an absolute assigned workspace."));
    if (!Array.isArray(permissions) || permissions.some(item => !ROLE_CAPABILITIES[task.role].includes(item))) {
      return reject(new Error("Worker permissions exceed the role capability policy."));
    }
    const prompt = String(task.prompt || "");
    assertWorkerInputSafe({ prompt, context });
    const payload = {
      task: { id: String(task.id), role: task.role, prompt },
      context,
      workspace: path.resolve(workspace),
      permissions: [...permissions]
    };
    if (byteSize(payload) > MAX_MESSAGE_BYTES) return reject(new Error("Worker request exceeds the 128 KB IPC limit."));
    if (signal?.aborted) return reject(new Error("Worker cancelled before process start."));

    const child = fork(CHILD_ENTRY, [], {
      cwd: payload.workspace,
      env: safeEnvironment(process.env),
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      serialization: "json",
      windowsHide: true
    });
    let settled = false;
    let timeout;
    const providerAbort = new AbortController();
    const pendingProviderRequests = new Set();
    let killTimer;

    const cleanup = () => {
      clearTimeout(timeout);
      clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
      providerAbort.abort();
      if (child.connected) child.disconnect();
    };
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(result);
    };
    const terminate = reason => {
      if (settled) return;
      finish(new Error(reason));
      try { child.kill("SIGTERM"); } catch {}
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try { child.kill("SIGKILL"); } catch {}
        }
      }, killGraceMs);
      killTimer.unref?.();
    };
    const onAbort = () => terminate("Worker cancelled by the parent.");
    signal?.addEventListener("abort", onAbort, { once: true });
    timeout = setTimeout(() => terminate("Worker timed out after " + maxRuntimeMs + " ms."), maxRuntimeMs);
    timeout.unref?.();

    child.once("error", error => finish(new Error("Worker process failed to start: " + error.message)));
    child.on("message", message => {
      if (!message || typeof message !== "object" || byteSize(message) > MAX_MESSAGE_BYTES) {
        terminate("Worker returned an invalid or oversized IPC message.");
      } else if (message.type === "provider_request") {
        const requestId = message.requestId;
        const input = message.input;
        if (!providerBroker || typeof requestId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(requestId) ||
          !input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !["prompt", "messages", "maxTokens"].includes(key)) ||
          pendingProviderRequests.has(requestId)) {
          terminate("Worker sent an invalid or unsupported provider request.");
          return;
        }
        pendingProviderRequests.add(requestId);
        Promise.resolve().then(() => providerBroker({
          ...input,
          role: task.role,
          taskId: task.id
        }, { signal: providerAbort.signal })).then(result => {
          pendingProviderRequests.delete(requestId);
          if (!settled && child.connected) {
            try { assertNoSecrets(result, "provider response"); }
            catch { terminate("Provider response contained secret-like data and was blocked."); return; }
            if (byteSize(result) > MAX_MESSAGE_BYTES) {
              terminate("Provider response exceeded the worker IPC limit.");
              return;
            }
            child.send({ type: "provider_response", requestId, result });
          }
        }).catch(error => {
          pendingProviderRequests.delete(requestId);
          if (!settled && child.connected) {
            child.send({ type: "provider_response", requestId, error: String(error?.message || "Provider request failed.").slice(0, 500) });
          }
        });
      } else if (message.type === "result") {
        try { assertNoSecrets(message.result, "result"); }
        catch { terminate("Worker result contained secret-like data and was blocked."); return; }
        finish(null, { ...message.result, pid: child.pid });
        try { child.kill("SIGTERM"); } catch {}
      } else if (message.type === "error") {
        finish(new Error(String(message.error || "Worker execution failed.").slice(0, 1000)));
        try { child.kill("SIGTERM"); } catch {}
      }
    });
    child.once("exit", (code, exitSignal) => {
      if (!settled) finish(new Error("Worker process exited unexpectedly (code " + code + ", signal " + exitSignal + ")."));
    });
    child.send({ type: "run", payload }, error => {
      if (error) finish(new Error("Could not send worker task over IPC: " + error.message));
    });
  });
}
