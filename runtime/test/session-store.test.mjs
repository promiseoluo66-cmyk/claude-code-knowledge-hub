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
      /invalid workspace or message data/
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
