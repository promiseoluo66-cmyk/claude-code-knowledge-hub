import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const MAX_SESSION_BYTES = 10 * 1024 * 1024;
const MAX_SESSION_MESSAGES = 5000;

function validMessages(messages) {
  return Array.isArray(messages) &&
    messages.length <= MAX_SESSION_MESSAGES &&
    messages.every(message =>
      message && typeof message === "object" &&
      ["user", "assistant"].includes(message.role) &&
      (typeof message.content === "string" || Array.isArray(message.content))
    );
}

async function inspectPathChain(target, { includeTarget = true } = {}) {
  const resolved = path.resolve(target);
  const parsed = path.parse(resolved);
  const segments = resolved.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let current = parsed.root;
  const limit = includeTarget ? segments.length : Math.max(0, segments.length - 1);
  for (let index = 0; index < limit; index++) {
    current = path.join(current, segments[index]);
    let stat;
    try { stat = await fs.lstat(current); }
    catch (error) {
      if (error.code === "ENOENT") return { missing: true };
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error("Session paths must not contain symbolic links: " + current);
    const isLast = index === segments.length - 1;
    if (!isLast && !stat.isDirectory()) throw new Error("Session parent path contains a non-directory component: " + current);
    if (isLast && includeTarget && !stat.isFile()) {
      if (stat.isDirectory()) return { directory: true };
      throw new Error("Session path must be a regular file.");
    }
  }
  return { missing: false };
}

async function preserveDamagedFile(sessionPath, suffix) {
  const preservedPath = sessionPath + "." + suffix + "-" + Date.now() + "-" + crypto.randomBytes(4).toString("hex");
  await fs.rename(sessionPath, preservedPath);
  return preservedPath;
}

async function syncDirectory(directory) {
  let handle;
  try {
    handle = await fs.open(directory, "r");
    await handle.sync();
  } catch (error) {
    const unsupportedOnWindows = process.platform === "win32" &&
      ["EACCES", "EISDIR", "EINVAL", "ENOTSUP", "EPERM"].includes(error.code);
    if (!unsupportedOnWindows) {
      throw new Error("Unable to sync the session directory after replacement: " + error.message, { cause: error });
    }
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function loadSession(sessionPath, workspace) {
  if (typeof sessionPath !== "string" || !path.isAbsolute(sessionPath)) {
    throw new Error("Session path must be absolute.");
  }
  const parent = await inspectPathChain(sessionPath, { includeTarget: false });
  if (parent.missing) return { messages: [], recovered: false };
  let target;
  try { target = await fs.lstat(sessionPath); }
  catch (error) {
    if (error.code === "ENOENT") return { messages: [], recovered: false };
    throw error;
  }
  if (target.isSymbolicLink()) {
    const preservedPath = await preserveDamagedFile(sessionPath, "symlink");
    return { messages: [], recovered: true, preservedPath, warning: "Session symlink was quarantined without following its target." };
  }
  if (target.isDirectory()) {
    return { messages: [], recovered: true, warning: "Session path is a directory, not a regular session file; it was left untouched." };
  }
  if (!target.isFile()) throw new Error("Session path must be a regular file.");

  if (target.size > MAX_SESSION_BYTES) {
    const preservedPath = await preserveDamagedFile(sessionPath, "oversized");
    return {
      messages: [],
      recovered: true,
      preservedPath,
      warning: "Session file exceeded the 10 MB safety limit; the original file was preserved."
    };
  }
  const raw = await fs.readFile(sessionPath, "utf8");

  let saved;
  try {
    saved = JSON.parse(raw);
  } catch {
    try {
      const preservedPath = await preserveDamagedFile(sessionPath, "corrupt");
      return { messages: [], recovered: true, preservedPath, warning: "Session JSON was invalid; the original file was preserved for recovery." };
    } catch (error) {
      return { messages: [], recovered: true, warning: "Session JSON was invalid and could not be moved aside: " + error.message };
    }
  }

  if (!saved || saved.workspace !== workspace || !validMessages(saved.messages)) {
    try {
      const preservedPath = await preserveDamagedFile(sessionPath, "untrusted");
      return { messages: [], recovered: true, preservedPath, warning: "Session metadata or message structure was invalid; the original file was preserved." };
    } catch (error) {
      return { messages: [], recovered: true, warning: "Session metadata or message structure was invalid and could not be moved aside: " + error.message };
    }
  }

  return { messages: saved.messages, recovered: false };
}

export async function saveSession(sessionPath, workspace, messages) {
  if (typeof sessionPath !== "string" || !path.isAbsolute(sessionPath) ||
      typeof workspace !== "string" || !path.isAbsolute(workspace) || !validMessages(messages)) {
    throw new Error("Refusing to save a session with invalid path, workspace, or message data.");
  }

  const serialized = JSON.stringify({
    workspace,
    updatedAt: new Date().toISOString(),
    messages
  }, null, 2);
  if (Buffer.byteLength(serialized, "utf8") > MAX_SESSION_BYTES) {
    throw new Error("Refusing to save a session larger than the 10 MB safety limit.");
  }

  const directory = path.dirname(sessionPath);
  await inspectPathChain(directory);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await inspectPathChain(directory);
  await fs.chmod(directory, 0o700);
  try {
    const existing = await fs.lstat(sessionPath);
    if (existing.isSymbolicLink()) throw new Error("Refusing to replace a session symlink.");
    if (!existing.isFile()) throw new Error("Session destination must be a regular file.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const temporaryPath = sessionPath + "." + process.pid + "." + crypto.randomUUID() + ".tmp";
  let handle;
  try {
    handle = await fs.open(temporaryPath, "wx", 0o600);
    await handle.writeFile(serialized, "utf8");
    await handle.chmod(0o600);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(temporaryPath, sessionPath);
    await syncDirectory(directory);
  } finally {
    await handle?.close().catch(() => {});
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}
