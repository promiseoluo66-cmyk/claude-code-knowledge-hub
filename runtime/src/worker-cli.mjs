const MAX_RESULT_CHARS = 4000;

function safePreview(value) {
  if (value === null || value === undefined) return "No result available.";
  let serialized;
  try { serialized = JSON.stringify(value); }
  catch { return "[Result could not be displayed.]"; }
  if (typeof serialized !== "string") return "No result available.";
  return serialized.length > MAX_RESULT_CHARS
    ? serialized.slice(0, MAX_RESULT_CHARS) + "… [truncated]"
    : serialized;
}

function printTask(task, write) {
  write("Task: " + task.id);
  write("Role: " + task.role);
  write("Status: " + task.status);
  if (task.createdAt) write("Created: " + task.createdAt);
  if (task.startedAt) write("Started: " + task.startedAt);
  if (task.finishedAt) write("Finished: " + task.finishedAt);
  if (task.error) write("Error: " + String(task.error).slice(0, 1000));
  if (task.result !== null && task.result !== undefined) {
    write("Result (untrusted; review before use): " + safePreview(task.result));
  }
}

function validTaskId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && !/[\s\0]/.test(value);
}

/**
 * Handle the interactive CLI's /workers command family.
 * The delegation adapter is injected so the CLI never invents an executor.
 */
export async function handleWorkerCommand({ input, delegation, write = console.log } = {}) {
  const source = String(input ?? "").trim();
  if (!/^\/workers(?:\s|$)/i.test(source)) return { handled: false };
  const parts = source.split(/\s+/);
  const action = (parts[1] || "list").toLowerCase();
  const taskId = parts[2];

  if (action === "help") {
    write("Worker commands:");
    write("/workers                 List worker tasks");
    write("/workers <task-id>       Inspect one task and its result");
    write("/workers wait <task-id>  Wait for a task to finish");
    write("/workers cancel <task-id> Request cancellation");
    return { handled: true };
  }

  if (!delegation) {
    write("Worker controls are not connected in this CLI session. The host must supply a worker executor before tasks can run.");
    return { handled: true };
  }

  if (action === "list" && (parts.length === 1 || parts.length === 2)) {
    const tasks = delegation.list();
    if (!tasks.length) write("No worker tasks in this session.");
    else {
      write("Worker tasks (" + tasks.length + "):");
      for (const task of tasks) write(task.id + "  " + task.role + "  " + task.status);
    }
    return { handled: true };
  }

  if (action === "wait" || action === "cancel") {
    if (parts.length !== 3 || !validTaskId(taskId)) {
      write("Usage: /workers " + action + " <task-id>");
      return { handled: true };
    }
    const task = delegation.get(taskId);
    if (!task) {
      write("Worker task not found: " + taskId);
      return { handled: true };
    }
    if (action === "wait") {
      try { printTask(await delegation.wait(taskId), write); }
      catch (error) { write("Could not wait for worker: " + error.message); }
      return { handled: true };
    }
    const cancelled = delegation.cancel(taskId);
    write(cancelled
      ? "Cancellation requested for " + taskId + ". Running cancellation is cooperative; the worker must observe its abort signal."
      : "Cancellation was not accepted. The task may already be terminal.");
    return { handled: true };
  }

  if (parts.length === 2 && validTaskId(action)) {
    const task = delegation.get(action);
    if (!task) write("Worker task not found: " + action);
    else printTask(task, write);
    return { handled: true };
  }

  write("Usage: /workers [help | <task-id> | wait <task-id> | cancel <task-id>]");
  return { handled: true };
}
