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

async function preserveDamagedFile(sessionPath, suffix) {
  const preservedPath = sessionPath + "." + suffix + "-" + Date.now() + "-" + crypto.randomBytes(4).toString("hex");
  await fs.rename(sessionPath, preservedPath);
  return preservedPath;
}

export async function loadSession(sessionPath, workspace) {
  let raw;
  try {
    const stat = await fs.stat(sessionPath);
    if (stat.size > MAX_SESSION_BYTES) {
      const preservedPath = await preserveDamagedFile(sessionPath, "oversized");
      return {
        messages: [],
        recovered: true,
        preservedPath,
        warning: "Session file exceeded the 10 MB safety limit; the original file was preserved."
      };
    }
    raw = await fs.readFile(sessionPath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return { messages: [], recovered: false };
    throw error;
  }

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
  if (typeof workspace !== "string" || !path.isAbsolute(workspace) || !validMessages(messages)) {
    throw new Error("Refusing to save a session with invalid workspace or message data.");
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
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700);
  const temporaryPath = sessionPath + "." + process.pid + "." + crypto.randomUUID() + ".tmp";
  let handle;
  try {
    handle = await fs.open(temporaryPath, "wx", 0o600);
    await handle.writeFile(serialized, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(temporaryPath, sessionPath);
    await fs.chmod(sessionPath, 0o600);
  } finally {
    await handle?.close().catch(() => {});
    await fs.rm(temporaryPath, { force: true }).catch(() => {});
  }
}
