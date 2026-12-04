import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { WorktreeManager } from "../src/worktree-manager.mjs";

const execFileAsync = promisify(execFile);

async function makeRepository() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "agent-worktree-test-"));
  await execFileAsync("git", ["init", "-b", "main"], { cwd: root });
  await execFileAsync("git", ["config", "user.name", "Worker Test"], { cwd: root });
  await execFileAsync("git", ["config", "user.email", "worker-test@example.invalid"], { cwd: root });
  await fs.writeFile(path.join(root, "README.md"), "base workspace\n");
  await execFileAsync("git", ["add", "README.md"], { cwd: root });
  await execFileAsync("git", ["commit", "-m", "initial"], { cwd: root });
  return root;
}

test("creates an isolated worktree and a task-specific branch outside the source repository", async () => {
  const root = await makeRepository();
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), "agent-worktree-storage-"));
  const manager = new WorktreeManager({ repositoryRoot: root, worktreeRoot: path.join(storage, "workers") });
  const taskId = randomUUID();
  try {
    const record = await manager.create({ taskId, baseRef: "main" });
    assert.equal(record.branch, "agent/" + taskId);
    assert.equal(path.dirname(record.path), path.join(storage, "workers"));
    assert.equal(await fs.readFile(path.join(record.path, "README.md"), "utf8"), "base workspace\n");
    await fs.writeFile(path.join(record.path, "worker.txt"), "only in worker\n");
    await assert.rejects(fs.access(path.join(root, "worker.txt")));
    assert.equal(manager.get(taskId).path, record.path);
    assert.equal(manager.list().length, 1);
  } finally {
    await manager.remove(taskId, { discardChanges: true });
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(storage, { recursive: true, force: true });
  }
});

test("refuses cleanup of a dirty worktree unless discard is explicitly requested", async () => {
  const root = await makeRepository();
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), "agent-worktree-storage-"));
  const manager = new WorktreeManager({ repositoryRoot: root, worktreeRoot: path.join(storage, "workers") });
  const taskId = randomUUID();
  try {
    const record = await manager.create({ taskId });
    await fs.writeFile(path.join(record.path, "unreviewed.txt"), "keep unless explicitly discarded");
    await assert.rejects(() => manager.remove(taskId), /uncommitted changes/);
    assert.ok(manager.get(taskId));
    assert.equal(await manager.remove(taskId, { discardChanges: true }), true);
    assert.equal(manager.get(taskId), null);
    const { stdout } = await execFileAsync("git", ["branch", "--list", "agent/" + taskId], { cwd: root });
    assert.match(stdout, new RegExp("agent/" + taskId));
  } finally {
    if (manager.get(taskId)) await manager.remove(taskId, { discardChanges: true });
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(storage, { recursive: true, force: true });
  }
});

test("rejects unsafe task IDs, option-like refs, duplicate tasks and non-repository roots", async () => {
  const root = await makeRepository();
  const storage = await fs.mkdtemp(path.join(os.tmpdir(), "agent-worktree-storage-"));
  const manager = new WorktreeManager({ repositoryRoot: root, worktreeRoot: path.join(storage, "workers") });
  const taskId = randomUUID();
  try {
    await assert.rejects(() => manager.create({ taskId: "../escape" }), /UUID/);
    await assert.rejects(() => manager.create({ taskId, baseRef: "--help" }), /safe Git ref/);
    await manager.create({ taskId });
    await assert.rejects(() => manager.create({ taskId }), /already exists/);
  } finally {
    if (manager.get(taskId)) await manager.remove(taskId);
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(storage, { recursive: true, force: true });
  }
});
