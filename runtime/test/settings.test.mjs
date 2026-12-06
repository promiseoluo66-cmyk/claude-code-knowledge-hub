import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { normalizeSettings, readSettings, writeSettings, exportSettings, importSettings } from "../src/settings.mjs";

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "rapid-agent-settings-"));
}

test("settings allowlist accepts bounded preferences and never preserves secrets or unknown keys", () => {
  const settings = normalizeSettings({
    model: "deepseek-ai/DeepSeek-V4-Flash-0731",
    baseUrl: "https://wekoya-api.wekoya.tech/v1",
    contextBudget: 48000,
    maxTokens: 4096,
    requestTimeoutMs: 60000,
    providerRetries: 2,
    WEKOYA_API_KEY: "must-not-export",
    arbitrary: "must-not-export"
  });
  assert.deepEqual(settings, {
    schemaVersion: 1,
    model: "deepseek-ai/DeepSeek-V4-Flash-0731",
    baseUrl: "https://wekoya-api.wekoya.tech/v1",
    contextBudget: 48000,
    maxTokens: 4096,
    requestTimeoutMs: 60000,
    providerRetries: 2
  });
  assert.equal(JSON.stringify(settings).includes("must-not-export"), false);
});

test("settings validation rejects unsafe URLs and out-of-range values", () => {
  assert.throws(() => normalizeSettings({ baseUrl: "http://evil.example" }), /HTTPS/);
  assert.throws(() => normalizeSettings({ baseUrl: "https://user:pass@example.com" }), /URL/);
  assert.throws(() => normalizeSettings({ providerRetries: 99 }), /providerRetries/);
  assert.throws(() => normalizeSettings({ model: "bad\nmodel" }), /model/);
});

test("settings store writes owner-only data and restores validated settings", async () => {
  const directory = await tempDir();
  const target = path.join(directory, "settings.json");
  try {
    await writeSettings(target, { model: "test-model", providerRetries: 1 });
    const stat = await fs.stat(target);
    assert.equal(stat.mode & 0o777, 0o600);
    assert.deepEqual(await readSettings(target), normalizeSettings({ model: "test-model", providerRetries: 1 }));
    assert.deepEqual((await fs.readdir(directory)).filter(name => name.endsWith(".tmp")), []);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("settings import and export preserve only validated portable preferences", async () => {
  const directory = await tempDir();
  const source = path.join(directory, "source.json");
  const exported = path.join(directory, "exported.json");
  try {
    await writeSettings(source, { model: "portable-model", providerRetries: 3 });
    const imported = await importSettings(source);
    assert.equal(imported.model, "portable-model");
    assert.equal(imported.providerRetries, 3);
    await exportSettings(exported, imported);
    const raw = await fs.readFile(exported, "utf8");
    assert.equal(JSON.parse(raw).schemaVersion, 1);
    assert.equal(raw.includes("WEKOYA_API_KEY"), false);
    assert.equal((await readSettings(exported)).model, "portable-model");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("invalid or oversized imports leave the existing settings unchanged", async () => {
  const directory = await tempDir();
  const target = path.join(directory, "settings.json");
  const source = path.join(directory, "bad.json");
  try {
    await writeSettings(target, { model: "keep-this" });
    await fs.writeFile(source, JSON.stringify({ schemaVersion: 1, model: "bad", baseUrl: "http://invalid" }));
    await assert.rejects(() => importSettings(source), /HTTPS/);
    assert.equal((await readSettings(target)).model, "keep-this");
    await fs.writeFile(source, "x".repeat(65537));
    await assert.rejects(() => importSettings(source), /64 KB/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("settings store refuses symlink destinations and symlink imports", async () => {
  const directory = await tempDir();
  const target = path.join(directory, "settings.json");
  const link = path.join(directory, "linked.json");
  const outside = path.join(directory, "outside.json");
  try {
    await fs.writeFile(outside, JSON.stringify({ schemaVersion: 1, model: "outside" }));
    await fs.symlink(outside, link);
    await assert.rejects(() => readSettings(link), /symbolic link/);
    await assert.rejects(() => writeSettings(link, { model: "nope" }), /symbolic link/);
    await writeSettings(target, { model: "safe" });
    assert.equal((await readSettings(target)).model, "safe");
    assert.equal((await fs.readFile(outside, "utf8")).includes("nope"), false);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("environment settings respect explicit environment overrides and omit API credentials", async () => {
  const { applySettingsToEnvironment, settingsFromEnvironment } = await import("../src/settings.mjs");
  const environment = { WEKOYA_MODEL: "env-model", WEKOYA_API_KEY: "secret-value" };
  applySettingsToEnvironment({ model: "saved-model", providerRetries: 1 }, environment);
  const portable = settingsFromEnvironment(environment);
  assert.equal(portable.model, "env-model");
  assert.equal(portable.providerRetries, 1);
  assert.equal(JSON.stringify(portable).includes("secret-value"), false);
  assert.equal(environment.WEKOYA_API_KEY, "secret-value");
});

test("settings export refuses to overwrite an existing destination by default", async () => {
  const directory = await tempDir();
  const target = path.join(directory, "existing.json");
  try {
    await writeSettings(target, { model: "original" });
    await assert.rejects(() => exportSettings(target, { model: "replacement" }), /already exists/);
    assert.equal((await readSettings(target)).model, "original");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
