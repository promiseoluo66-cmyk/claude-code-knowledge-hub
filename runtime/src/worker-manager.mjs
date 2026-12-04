import { randomUUID } from "node:crypto";

const WORKER_ROLES = new Set(["research", "coding", "testing", "security"]);
const TERMINAL = new Set(["completed", "failed", "cancelled"]);

function cloneContext(context) {
  const source = context ?? {};
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    throw new TypeError("Worker context must be a JSON-serializable object.");
  }
  const seen = new WeakSet();
  function validate(value) {
    if (value === null || ["string", "boolean"].includes(typeof value)) return;
    if (typeof value === "number" && Number.isFinite(value)) return;
    if (typeof value !== "object") throw new TypeError("Worker context must be JSON-serializable.");
    if (seen.has(value)) throw new TypeError("Worker context must not contain circular references.");
    const prototype = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Worker context must contain only plain objects and arrays.");
    }
    seen.add(value);
    for (const item of Array.isArray(value) ? value : Object.values(value)) validate(item);
    seen.delete(value);
  }
  validate(source);
  return JSON.parse(JSON.stringify(source));
}

function snapshot(task) {
  return {
    id: task.id,
    role: task.role,
    prompt: task.prompt,
    status: task.status,
    createdAt: task.createdAt,
    startedAt: task.startedAt,
    finishedAt: task.finishedAt,
    result: task.result === undefined ? null : structuredClone(task.result),
    error: task.error,
    cancelRequested: task.cancelRequested
  };
}

/**
 * In-memory worker lifecycle foundation.
 * The injected runner owns execution; a later stage supplies isolated worktrees/processes.
 */
export class WorkerManager {
  #runner;
  #maxConcurrency;
  #tasks = new Map();
  #queue = [];
  #active = 0;

  constructor({ runner, maxConcurrency = 2 } = {}) {
    if (typeof runner !== "function") throw new TypeError("WorkerManager requires a runner function.");
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 4) {
      throw new RangeError("maxConcurrency must be an integer from 1 to 4.");
    }
    this.#runner = runner;
    this.#maxConcurrency = maxConcurrency;
  }

  spawn({ role, prompt, context = {} } = {}) {
    if (!WORKER_ROLES.has(role)) {
      throw new TypeError("Unsupported worker role. Choose research, coding, testing, or security.");
    }
    if (typeof prompt !== "string" || !prompt.trim()) {
      throw new TypeError("Worker prompt is required.");
    }
    const task = {
      id: randomUUID(),
      role,
      prompt: prompt.trim(),
      context: cloneContext(context),
      status: "queued",
      createdAt: new Date().toISOString(),
      startedAt: null,
      finishedAt: null,
      result: undefined,
      error: null,
      cancelRequested: false,
      controller: new AbortController(),
      resolve: null,
      completion: null
    };
    task.completion = new Promise(resolve => { task.resolve = resolve; });
    this.#tasks.set(task.id, task);
    this.#queue.push(task.id);
    this.#pump();
    return snapshot(task);
  }

  get(taskId) {
    const task = this.#tasks.get(taskId);
    return task ? snapshot(task) : null;
  }

  list() {
    return [...this.#tasks.values()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map(snapshot);
  }

  wait(taskId) {
    const task = this.#tasks.get(taskId);
    if (!task) throw new Error("Unknown worker task: " + taskId);
    if (TERMINAL.has(task.status)) return Promise.resolve(snapshot(task));
    return task.completion.then(snapshot);
  }

  cancel(taskId) {
    const task = this.#tasks.get(taskId);
    if (!task || TERMINAL.has(task.status)) return false;
    task.cancelRequested = true;
    if (task.status === "queued") {
      this.#queue = this.#queue.filter(id => id !== taskId);
      task.status = "cancelled";
      task.context = null;
      task.finishedAt = new Date().toISOString();
      task.resolve(task);
      return true;
    }
    task.controller.abort(new Error("Worker cancellation requested."));
    return true;
  }

  #pump() {
    while (this.#active < this.#maxConcurrency && this.#queue.length) {
      const taskId = this.#queue.shift();
      const task = this.#tasks.get(taskId);
      if (!task || task.status !== "queued") continue;
      this.#active++;
      task.status = "running";
      task.startedAt = new Date().toISOString();
      void this.#execute(task);
    }
  }

  async #execute(task) {
    try {
      const result = await this.#runner({
        task: {
          id: task.id,
          role: task.role,
          prompt: task.prompt
        },
        context: structuredClone(task.context),
        signal: task.controller.signal
      });
      if (task.cancelRequested) {
        task.status = "cancelled";
      } else {
        task.result = result === undefined ? null : structuredClone(result);
        task.status = "completed";
      }
    } catch (error) {
      if (task.cancelRequested || error?.name === "AbortError") {
        task.status = "cancelled";
      } else {
        task.status = "failed";
        task.error = error instanceof Error ? error.message : String(error);
      }
    } finally {
      task.context = null;
      task.finishedAt = new Date().toISOString();
      task.resolve(task);
      this.#active--;
      this.#pump();
    }
  }
}

export const workerRoles = Object.freeze([...WORKER_ROLES]);
