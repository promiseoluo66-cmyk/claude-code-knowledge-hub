import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadSession, saveSession } from "../src/session-store.mjs";

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), "rapid-agent-session-"));
}

test("session store atomically saves and restores valid conversation data", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const workspace = path.join(directory, "workspace");
  const messages = [
    { role: "user", content: "Inspect this project" },
    { role: "assistant", content: [{ type: "text", text: "I will inspect it." }] }
  ];
  try {
    await saveSession(sessionPath, workspace, messages);
    const restored = await loadSession(sessionPath, workspace);
    assert.deepEqual(restored.messages, messages);
    assert.equal(restored.recovered, false);
    const stat = await fs.stat(sessionPath);
    assert.equal(stat.mode & 0o777, 0o600);
    assert.deepEqual((await fs.readdir(directory)).filter(name => name.endsWith(".tmp")), []);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("corrupt session JSON is preserved instead of silently discarded", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const damaged = "{not valid JSON";
  try {
    await fs.writeFile(sessionPath, damaged);
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, true);
    assert.match(restored.warning, /invalid/);
    assert.ok(restored.preservedPath);
    assert.equal(await fs.readFile(restored.preservedPath, "utf8"), damaged);
    await saveSession(sessionPath, directory, [{ role: "user", content: "fresh session" }]);
    assert.equal((await loadSession(sessionPath, directory)).messages[0].content, "fresh session");
    assert.equal(await fs.readFile(restored.preservedPath, "utf8"), damaged);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("session from another workspace is quarantined and not restored", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  try {
    await saveSession(sessionPath, path.join(directory, "old-workspace"), [{ role: "user", content: "private context" }]);
    const restored = await loadSession(sessionPath, path.join(directory, "new-workspace"));
    assert.equal(restored.recovered, true);
    assert.deepEqual(restored.messages, []);
    assert.ok(restored.preservedPath);
    assert.match(await fs.readFile(restored.preservedPath, "utf8"), /private context/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("session store rejects invalid message structures without replacing prior data", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  try {
    await saveSession(sessionPath, directory, [{ role: "user", content: "keep me" }]);
    await assert.rejects(
      () => saveSession(sessionPath, directory, [{ role: "system", content: "invalid" }]),
      /invalid path, workspace, or message data/
    );
    assert.equal((await loadSession(sessionPath, directory)).messages[0].content, "keep me");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("oversized session files are quarantined without loading their contents", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const oversized = "x".repeat(10 * 1024 * 1024 + 1);
  try {
    await fs.writeFile(sessionPath, oversized);
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, true);
    assert.deepEqual(restored.messages, []);
    assert.match(restored.warning, /10 MB safety limit/);
    assert.ok(restored.preservedPath);
    assert.equal((await fs.stat(restored.preservedPath)).size, Buffer.byteLength(oversized));
    await assert.rejects(
      () => saveSession(sessionPath, directory, [{ role: "user", content: oversized }]),
      /larger than the 10 MB safety limit/
    );
    assert.equal((await fs.stat(restored.preservedPath)).size, Buffer.byteLength(oversized));
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("sessions with excessive message counts are quarantined", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  try {
    await fs.writeFile(sessionPath, JSON.stringify({
      workspace: directory,
      messages: Array.from({ length: 5001 }, () => ({ role: "user", content: "x" }))
    }));
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, true);
    assert.deepEqual(restored.messages, []);
    assert.ok(restored.preservedPath);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("concurrent session saves leave one complete valid snapshot and no temp files", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  try {
    const writes = Array.from({ length: 24 }, (_, index) =>
      saveSession(sessionPath, directory, [
        { role: "user", content: "writer-" + index + ":" + "x".repeat(12000) },
        { role: "assistant", content: "complete-" + index }
      ])
    );
    await Promise.all(writes);
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, false);
    assert.match(restored.messages[0].content, /^writer-\d+:/);
    assert.match(restored.messages[1].content, /^complete-\d+$/);
    assert.deepEqual((await fs.readdir(directory)).filter(name => name.endsWith(".tmp")), []);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("an interrupted temporary write does not replace or corrupt the last committed session", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  const orphanPath = sessionPath + ".interrupted.tmp";
  try {
    await saveSession(sessionPath, directory, [{ role: "user", content: "last complete snapshot" }]);
    await fs.writeFile(orphanPath, '{"workspace":');
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, false);
    assert.equal(restored.messages[0].content, "last complete snapshot");
    assert.equal(await fs.readFile(orphanPath, "utf8"), '{"workspace":');
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("a session symlink is quarantined without reading or modifying its target", async () => {
  const directory = await temporaryDirectory();
  const target = path.join(directory, "private-target.json");
  const sessionPath = path.join(directory, "session.json");
  const secret = JSON.stringify({ workspace: directory, messages: [{ role: "user", content: "do not load" }] });
  try {
    await fs.writeFile(target, secret);
    await fs.symlink(target, sessionPath);
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, true);
    assert.deepEqual(restored.messages, []);
    assert.match(restored.warning, /symlink was quarantined/);
    assert.ok(restored.preservedPath);
    assert.equal((await fs.lstat(restored.preservedPath)).isSymbolicLink(), true);
    assert.equal(await fs.readFile(target, "utf8"), secret);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("session directories are reported as damaged and never overwritten", async () => {
  const directory = await temporaryDirectory();
  const sessionPath = path.join(directory, "session.json");
  try {
    await fs.mkdir(sessionPath);
    await fs.writeFile(path.join(sessionPath, "keep.txt"), "preserve directory contents");
    const restored = await loadSession(sessionPath, directory);
    assert.equal(restored.recovered, true);
    assert.deepEqual(restored.messages, []);
    assert.match(restored.warning, /directory, not a regular session file/);
    await assert.rejects(
      () => saveSession(sessionPath, directory, [{ role: "user", content: "replace" }]),
      /destination must be a regular file/
    );
    assert.equal(await fs.readFile(path.join(sessionPath, "keep.txt"), "utf8"), "preserve directory contents");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("session parent symlinks are rejected without touching external directories", async () => {
  const directory = await temporaryDirectory();
  const outside = await temporaryDirectory();
  const link = path.join(directory, "linked-state");
  const sessionPath = path.join(link, "session.json");
  try {
    await fs.symlink(outside, link, process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(
      () => saveSession(sessionPath, directory, [{ role: "user", content: "must not escape" }]),
      /must not contain symbolic links/
    );
    await assert.rejects(() => loadSession(sessionPath, directory), /must not contain symbolic links/);
    assert.deepEqual(await fs.readdir(outside), []);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});
