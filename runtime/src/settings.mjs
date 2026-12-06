import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const MAX_SETTINGS_BYTES = 64 * 1024;
const DEFAULTS = Object.freeze({
  schemaVersion: 1,
  model: "deepseek-v4-flash",
  baseUrl: "https://wekoya-api.wekoya.tech/v1",
  contextBudget: 48000,
  maxTokens: 4096,
  requestTimeoutMs: 60000,
  providerRetries: 2
});

function boundedInteger(value, fallback, minimum, maximum, name) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error("Invalid settings value for " + name + ".");
  }
  return value;
}

export function normalizeSettings(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Settings must be a JSON object.");
  }
  if (input.schemaVersion !== undefined && input.schemaVersion !== 1) {
    throw new Error("Unsupported settings schema version.");
  }
  const model = input.model === undefined ? DEFAULTS.model : input.model;
  if (typeof model !== "string" || !model.trim() || model.length > 200 || /[\u0000-\u001f\u007f]/.test(model)) {
    throw new Error("Invalid settings value for model.");
  }
  const rawBaseUrl = input.baseUrl === undefined ? DEFAULTS.baseUrl : input.baseUrl;
  if (typeof rawBaseUrl !== "string" || rawBaseUrl.length > 2048) {
    throw new Error("Invalid settings URL.");
  }
  let parsed;
  try { parsed = new URL(rawBaseUrl); }
  catch { throw new Error("Invalid settings URL."); }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("Invalid settings URL: credentials, query strings, and fragments are not allowed.");
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "wekoya-api.wekoya.tech" || parsed.pathname.replace(/\/+$/, "") !== "/v1") {
    throw new Error("Settings baseUrl must use the official Wekoya HTTPS /v1 endpoint.");
  }
  const baseUrl = rawBaseUrl.replace(/\/+$/, "");
  return {
    schemaVersion: 1,
    model: model.trim(),
    baseUrl,
    contextBudget: boundedInteger(input.contextBudget, DEFAULTS.contextBudget, 1000, 200000, "contextBudget"),
    maxTokens: boundedInteger(input.maxTokens, DEFAULTS.maxTokens, 256, 32768, "maxTokens"),
    requestTimeoutMs: boundedInteger(input.requestTimeoutMs, DEFAULTS.requestTimeoutMs, 1000, 300000, "requestTimeoutMs"),
    providerRetries: boundedInteger(input.providerRetries, DEFAULTS.providerRetries, 0, 5, "providerRetries")
  };
}

async function inspectPath(target, includeTarget) {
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
      if (error.code === "ENOENT") return;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error("Settings paths must not contain a symbolic link: " + current);
    if (index < segments.length - 1 && !stat.isDirectory()) {
      throw new Error("Settings parent path must contain only directories.");
    }
  }
}

async function syncDirectory(directory) {
  let handle;
  try {
    handle = await fs.open(directory, "r");
    await handle.sync();
  } catch (error) {
    if (!(process.platform === "win32" && ["EACCES", "EISDIR", "EINVAL", "ENOTSUP", "EPERM"].includes(error.code))) {
      throw error;
    }
  } finally {
    await handle?.close().catch(() => {});
  }
}

export async function readSettings(filePath) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
    throw new Error("Settings path must be absolute.");
  }
  await inspectPath(filePath, false);
  let stat;
  try { stat = await fs.lstat(filePath); }
  catch (error) {
    if (error.code === "ENOENT") return normalizeSettings();
    throw error;
  }
  if (stat.isSymbolicLink()) throw new Error("Settings file is a symbolic link.");
  if (!stat.isFile()) throw new Error("Settings path must be a regular file.");
  if (stat.size > MAX_SETTINGS_BYTES) throw new Error("Settings file exceeds the 64 KB safety limit.");
  const raw = await fs.readFile(filePath, "utf8");
  if (Buffer.byteLength(raw, "utf8") > MAX_SETTINGS_BYTES) {
    throw new Error("Settings file exceeds the 64 KB safety limit.");
  }
  let parsed;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("Settings file contains invalid JSON."); }
  return normalizeSettings(parsed);
}

export async function writeSettings(filePath, input, { overwrite = true } = {}) {
  if (typeof filePath !== "string" || !path.isAbsolute(filePath)) {
    throw new Error("Settings path must be absolute.");
  }
  const settings = normalizeSettings(input);
  const directory = path.dirname(filePath);
  await inspectPath(directory, true);
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await inspectPath(directory, true);
  try {
    const existing = await fs.lstat(filePath);
    if (existing.isSymbolicLink()) throw new Error("Refusing to write through a settings symbolic link.");
    if (!existing.isFile()) throw new Error("Settings destination must be a regular file.");
    if (!overwrite) throw new Error("Settings export destination already exists.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const temporary = path.join(directory, ".settings-" + process.pid + "-" + crypto.randomUUID() + ".tmp");
  let handle;
  try {
    handle = await fs.open(temporary, "wx", 0o600);
    await handle.writeFile(JSON.stringify(settings, null, 2) + "\n", "utf8");
    await handle.chmod(0o600);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(temporary, filePath);
    await syncDirectory(directory);
  } finally {
    await handle?.close().catch(() => {});
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
  return settings;
}

export async function exportSettings(filePath, settings) {
  return writeSettings(filePath, settings, { overwrite: false });
}

export async function importSettings(filePath) {
  return readSettings(filePath);
}

export function applySettingsToEnvironment(settings, environment = process.env) {
  const safe = normalizeSettings(settings);
  const values = {
    WEKOYA_MODEL: safe.model,
    WEKOYA_BASE_URL: safe.baseUrl,
    AGENT_CONTEXT_BUDGET: String(safe.contextBudget),
    AGENT_MAX_TOKENS: String(safe.maxTokens),
    AGENT_REQUEST_TIMEOUT_MS: String(safe.requestTimeoutMs),
    AGENT_PROVIDER_RETRIES: String(safe.providerRetries)
  };
  for (const [key, value] of Object.entries(values)) {
    if (environment[key] === undefined || environment[key] === "") environment[key] = value;
  }
  return safe;
}

export function settingsFromEnvironment(environment = process.env) {
  return normalizeSettings({
    model: environment.WEKOYA_MODEL,
    baseUrl: environment.WEKOYA_BASE_URL,
    contextBudget: environment.AGENT_CONTEXT_BUDGET === undefined ? undefined : Number(environment.AGENT_CONTEXT_BUDGET),
    maxTokens: environment.AGENT_MAX_TOKENS === undefined ? undefined : Number(environment.AGENT_MAX_TOKENS),
    requestTimeoutMs: environment.AGENT_REQUEST_TIMEOUT_MS === undefined ? undefined : Number(environment.AGENT_REQUEST_TIMEOUT_MS),
    providerRetries: environment.AGENT_PROVIDER_RETRIES === undefined ? undefined : Number(environment.AGENT_PROVIDER_RETRIES)
  });
}
