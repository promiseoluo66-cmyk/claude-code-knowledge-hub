#!/usr/bin/env node
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { loadSession, saveSession as persistSession } from "./session-store.mjs";
import { runAgent } from "./agent.mjs";
import { workspaceRoot } from "./tools.mjs";
import { compactConversation, contextStats } from "./context.mjs";
import { readSettings, writeSettings, exportSettings, importSettings, applySettingsToEnvironment, settingsFromEnvironment } from "./settings.mjs";
import { handleWorkerCommand } from "./worker-cli.mjs";
import { createWorkerDelegation } from "./worker-delegation.mjs";

const root = workspaceRoot();
const sessionId = crypto.createHash("sha256").update(root).digest("hex").slice(0, 24);
const settingsPath = path.join(os.homedir(), ".rapid-agent", "settings.json");
const stateDir = path.join(os.homedir(), ".rapid-agent", "sessions");
const sessionPath = path.join(stateDir, sessionId + ".json");
await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
applySettingsToEnvironment(await readSettings(settingsPath));
const restored = await loadSession(sessionPath, root);
let messages = restored.messages;
if (restored.warning) {
  console.error("Session recovery warning: " + restored.warning);
  if (restored.preservedPath) console.error("Preserved session copy: " + restored.preservedPath);
}

const prompt = process.argv.slice(2).join(" ").trim();
const rl = process.stdin.isTTY ? readline.createInterface({ input: stdin, output: stdout }) : null;
// The standalone CLI now uses the isolated process executor and per-task Git worktrees.
// No provider API key or parent conversation is passed into worker processes.
const workerDelegation = createWorkerDelegation({ repositoryRoot: root });

async function approveOperation(operation) {
  if (!rl) return { approved: false, reason: "Interactive approval is required; operation was not run." };
  const answer = await rl.question("\nAllow this operation?\n\n  " + operation + "\n\nType YES to approve: ");
  return answer === "YES"
    ? { approved: true }
    : { approved: false, reason: "User denied the operation." };
}

async function saveSession(nextMessages) {
  await persistSession(sessionPath, root, nextMessages);
  messages = nextMessages;
}

async function compactSession() {
  const result = await compactConversation({ messages });
  await saveSession(result.messages);
  console.log("Compacted context: estimated " + result.beforeTokens.toLocaleString() + " -> " + result.afterTokens.toLocaleString() + " tokens.");
  console.log("Summarized " + result.summarizedMessages + " older messages; retained " + result.retainedMessages + " recent messages.");
}

function showContext() {
  const stats = contextStats(messages);
  console.log("Estimated context: " + stats.estimatedTokens.toLocaleString() + " / " + stats.budget.toLocaleString() + " tokens (" + stats.percent + "%).");
  if (stats.overBudget || stats.percent >= 80) console.log("Context is large. Run /compact when you choose; it makes a model request.");
}

async function handleSettings(commandText) {
  const separator = commandText.indexOf(" ");
  const action = (separator < 0 ? commandText : commandText.slice(0, separator)).toLowerCase();
  const suppliedPath = separator < 0 ? "" : commandText.slice(separator + 1).trim();
  if (!["export", "import"].includes(action) || !suppliedPath) {
    console.log("Usage: /settings export <file>  |  /settings import <file>");
    return;
  }
  const filePath = path.resolve(root, suppliedPath);
  if (action === "export") {
    try {
      await fs.lstat(filePath);
      const answer = rl ? await rl.question("File exists. Type YES to replace it: ") : "";
      if (answer !== "YES") {
        console.log("Export cancelled; existing file was not changed.");
        return;
      }
      await writeSettings(filePath, settingsFromEnvironment());
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await exportSettings(filePath, settingsFromEnvironment());
    }
    console.log("Portable settings exported to " + filePath + ". API keys are not included.");
    return;
  }
  if (!rl) throw new Error("Settings import requires the interactive CLI so you can confirm the change.");
  const imported = await importSettings(filePath);
  const answer = await rl.question("Import these non-secret settings into this agent profile? Type YES to confirm: ");
  if (answer !== "YES") {
    console.log("Import cancelled; current settings were not changed.");
    return;
  }
  await writeSettings(settingsPath, imported);
  console.log("Settings imported. They will apply the next time the CLI starts; environment variables still take priority.");
}

async function handlePrompt(userPrompt) {
  const result = await runAgent({
    prompt: userPrompt,
    messages,
    approve: approveOperation,
    onText: text => stdout.write(text)
  });
  await saveSession(result.messages);
  console.log("\nCompleted in " + result.turns + " model turn(s).");
}

async function handleWorkerInput(input) {
  await handleWorkerCommand({ input, delegation: workerDelegation, write: line => console.log(line) });
}

console.log("Coding Agent · Wekoya Bridge / DeepSeek\nWorkspace: " + root + "\nSession: " + sessionId);
console.log(messages.length ? "Restored previous conversation." : "New conversation.");
try {
  if (prompt) {
    if (prompt.toLowerCase() === "/context") showContext();
    else if (prompt.toLowerCase() === "/compact") await compactSession();
    else if (/^\/workers(?:\s|$)/i.test(prompt)) await handleWorkerInput(prompt);
    else await handlePrompt(prompt);
  } else if (rl) {
    while (true) {
      const input = await rl.question("\nYou> ");
      const command = input.trim().toLowerCase();
      if (["exit", "quit"].includes(command)) break;
      if (command.startsWith("/workers")) { await handleWorkerInput(input); continue; }
      if (command === "/clear") {
        messages = [];
        await fs.rm(sessionPath, { force: true });
        console.log("Conversation cleared.");
        continue;
      }
      if (command.startsWith("/settings ")) {
        try { await handleSettings(input.trim().slice("/settings ".length)); }
        catch (error) { console.error("Settings error: " + error.message); }
        continue;
      }
      if (command === "/context") { showContext(); continue; }
      if (command === "/compact") {
        try { await compactSession(); }
        catch (error) { console.error("Compaction error: " + error.message); }
        continue;
      }
      if (!input.trim()) continue;
      try { await handlePrompt(input); }
      catch (error) { console.error("Agent error: " + error.message); }
    }
  } else {
    console.error("Provide a task argument or run the agent in an interactive terminal.");
    process.exitCode = 1;
  }
} catch (error) {
  console.error("\nAgent error: " + error.message);
  process.exitCode = 1;
} finally {
  rl?.close();
}
