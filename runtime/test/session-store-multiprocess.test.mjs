import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { loadSession, saveSession } from "../src/session-store.mjs";

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), "rapid-agent-session-process-"));
}

function runWorker(sessionPath, workspace, marker, size = 1024 * 1024) {
  const moduleUrl = new URL("../src/session-store.mjs", import.meta.url).href;
  const script = `
    import { saveSession } from ${JSON.stringify(moduleUrl)};
    await saveSession(process.argv[1], process.argv[2], [
      { role: "user", content: process.argv[3] + ":" + "x".repeat(Number(process.argv[4])) },
      { role: "assistant", content: "complete:" + process.argv[3] }
    ]);
  `;
  return spawn(process.execPath, ["--input-type=module", "-e", script, sessionPath, workspace, marker, String(size)], {
    stdio: "ignore"
  });
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error("Session worker exited with code " + code + " signal " + signal));
    });
  });
}

test("independent processes can save the same session without producing a torn snapshot", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const children = [];
  try {
    for (let index = 0; index < 6; index++) {
      children.push(runWorker(sessionPath, directory, "process-" + index, 1024 * 1024));
    }
    await Promise.all(children.map(waitForExit));
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, false);
    assert.match(restored.messages[0].content, /^process-\d+:/);
    assert.equal(restored.messages[1].content, "complete:" + restored.messages[0].content.split(":")[0]);
    assert.deepEqual((await fs.readdir(directory)).filter(name => name.endsWith(".tmp")), []);
  } finally {
    for (const child of children) child.kill("SIGKILL");
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("killing a writer during temporary-file creation preserves the last durable session", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const workspace = directory;
  let child;
  try {
    await saveSession(sessionPath, workspace, [{ role: "user", content: "last durable snapshot" }]);
    child = runWorker(sessionPath, workspace, "crash-writer", 9 * 1024 * 1024);
    const exited = waitForExit(child).catch(() => {});
    const deadline = Date.now() + 10000;
    let temporaryFile;
    while (Date.now() < deadline) {
      const names = await fs.readdir(directory);
      temporaryFile = names.find(name => name.startsWith("session.json.") && name.endsWith(".tmp"));
      if (temporaryFile) break;
      if (child.exitCode !== null || child.signalCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 2));
    }
    assert.ok(temporaryFile, "worker should expose its temporary file before completing the large write");
    child.kill("SIGKILL");
    await exited;
    const restored = await loadSession(sessionPath, workspace);
    assert.equal(restored.recovered, false);
    assert.deepEqual(restored.messages, [{ role: "user", content: "last durable snapshot" }]);
  } finally {
    child?.kill("SIGKILL");
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("session replacement fsyncs the parent directory after atomic rename", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const originalOpen = fs.open;
  let directorySyncedAfterRename = false;
  const openSpy = mock.method(fs, "open", async function (...args) {
    const handle = await originalOpen.apply(this, args);
    if (args[0] === directory) {
      const originalSync = handle.sync.bind(handle);
      handle.sync = async () => {
        const saved = JSON.parse(await fs.readFile(sessionPath, "utf8"));
        directorySyncedAfterRename = saved.messages[0].content === "durable replacement";
        return originalSync();
      };
    }
    return handle;
  });
  try {
    await saveSession(sessionPath, directory, [{ role: "user", content: "durable replacement" }]);
    assert.equal(directorySyncedAfterRename, true, "the containing directory must be synced after rename");
  } finally {
    openSpy.mock.restore();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
