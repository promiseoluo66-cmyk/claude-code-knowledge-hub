import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

const execFileAsync = promisify(execFile);
const TASK_ID = /^[a-f0-9-]{36}$/i;
const SAFE_REF = /^(?!-)(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]{1,128}$/;

async function git(repositoryRoot, args, options = {}) {
  return execFileAsync("git", args, {
    cwd: repositoryRoot,
    timeout: 30_000,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
    ...options
  });
}

async function ensureDirectory(directory) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await fs.lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error("Worktree storage must be a real directory, not a symlink.");
  }
  if (process.platform !== "win32" && (info.mode & 0o077) !== 0) {
    throw new Error("Worktree storage permissions are too broad; use a directory accessible only to the current user.");
  }
}

export class WorktreeManager {
  #repositoryRoot;
  #storageRoot;
  #worktrees = new Map();

  constructor({ repositoryRoot, worktreeRoot } = {}) {
    if (!repositoryRoot || typeof repositoryRoot !== "string") {
      throw new TypeError("A repositoryRoot is required.");
    }
    this.#repositoryRoot = path.resolve(repositoryRoot);
    const identity = createHash("sha256").update(this.#repositoryRoot).digest("hex").slice(0, 16);
    this.#storageRoot = path.resolve(worktreeRoot || path.join(os.tmpdir(), "rapid-agent-worktrees", identity));
  }

  async initialize() {
    const realRoot = await fs.realpath(this.#repositoryRoot);
    const result = await git(realRoot, ["rev-parse", "--show-toplevel"]);
    const gitRoot = await fs.realpath(result.stdout.trim());
    if (gitRoot !== realRoot) throw new Error("Worktree manager must use the Git repository root.");
    await ensureDirectory(this.#storageRoot);
    const realStorage = await fs.realpath(this.#storageRoot);
    if (realStorage === realRoot || realRoot.startsWith(realStorage + path.sep) || realStorage.startsWith(realRoot + path.sep)) {
      throw new Error("Worktree storage must be outside the source repository.");
    }
    this.#repositoryRoot = realRoot;
    this.#storageRoot = realStorage;
    return { repositoryRoot: realRoot, worktreeRoot: realStorage };
  }

  async create({ taskId, baseRef = "HEAD" } = {}) {
    if (!TASK_ID.test(taskId || "")) throw new TypeError("taskId must be a UUID.");
    if (!SAFE_REF.test(baseRef || "")) throw new TypeError("baseRef is not a safe Git ref.");
    if (this.#worktrees.has(taskId)) throw new Error("A worktree already exists for this task.");
    await this.initialize();
    const directory = path.join(this.#storageRoot, taskId);
    const branch = "agent/" + taskId;
    try {
      await fs.lstat(directory);
      throw new Error("The target worktree directory already exists; refusing to overwrite it.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    await git(this.#repositoryRoot, ["rev-parse", "--verify", baseRef + "^{commit}"]);
    await git(this.#repositoryRoot, ["worktree", "add", "-b", branch, directory, baseRef]);
    const record = { taskId, branch, path: directory, baseRef, createdAt: new Date().toISOString() };
    this.#worktrees.set(taskId, record);
    return { ...record };
  }

  get(taskId) {
    const record = this.#worktrees.get(taskId);
    return record ? { ...record } : null;
  }

  list() {
    return [...this.#worktrees.values()].map(record => ({ ...record }));
  }

  async remove(taskId, { discardChanges = false } = {}) {
    const record = this.#worktrees.get(taskId);
    if (!record) return false;
    const realPath = await fs.realpath(record.path);
    if (realPath !== record.path || !realPath.startsWith(this.#storageRoot + path.sep)) {
      throw new Error("Refusing to remove a worktree outside the managed storage directory.");
    }
    const status = await git(record.path, ["status", "--porcelain", "--untracked-files=all"]);
    if (status.stdout.trim() && !discardChanges) {
      throw new Error("Worktree has uncommitted changes. Review or commit them, or explicitly set discardChanges: true.");
    }
    const args = ["worktree", "remove"];
    if (discardChanges) args.push("--force");
    args.push(record.path);
    await git(this.#repositoryRoot, args);
    this.#worktrees.delete(taskId);
    return true;
  }
}
