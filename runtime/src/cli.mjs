#!/usr/bin/env node
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { runAgent } from "./agent.mjs";
import { workspaceRoot } from "./tools.mjs";
import { compactConversation, contextStats } from "./context.mjs";

const root = workspaceRoot();
const sessionId = crypto.createHash("sha256").update(root).digest("hex").slice(0, 24);
const stateDir = path.join(os.homedir(), ".rapid-agent", "sessions");
const sessionPath = path.join(stateDir, sessionId + ".json");
await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
let messages = [];
try {
  const saved = JSON.parse(await fs.readFile(sessionPath, "utf8"));
  if (Array.isArray(saved.messages)) messages = saved.messages;
} catch (error) {
  if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
}

const prompt = process.argv.slice(2).join(" ").trim();
const rl = process.stdin.isTTY ? readline.createInterface({ input: stdin, output: stdout }) : null;

async function approveOperation(operation) {
  if (!rl) return { approved: false, reason: "Interactive approval is required; operation was not run." };
  const answer = await rl.question("\nAllow this operation?\n\n  " + operation + "\n\nType YES to approve: ");
  return answer === "YES"
    ? { approved: true }
    : { approved: false, reason: "User denied the operation." };
}

async function saveSession(nextMessages) {
  const temporary = sessionPath + "." + process.pid + ".tmp";
  await fs.writeFile(temporary, JSON.stringify({ workspace: root, updatedAt: new Date().toISOString(), messages: nextMessages }, null, 2), { mode: 0o600 });
  await fs.rename(temporary, sessionPath);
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

console.log("Coding Agent · GonkaRouter / DeepSeek\nWorkspace: " + root + "\nSession: " + sessionId);
console.log(messages.length ? "Restored previous conversation." : "New conversation.");
try {
  if (prompt) {
    if (prompt.toLowerCase() === "/context") showContext();
    else if (prompt.toLowerCase() === "/compact") await compactSession();
    else await handlePrompt(prompt);
  } else if (rl) {
    while (true) {
      const input = await rl.question("\nYou> ");
      const command = input.trim().toLowerCase();
      if (["exit", "quit"].includes(command)) break;
      if (command === "/clear") {
        messages = [];
        await fs.rm(sessionPath, { force: true });
        console.log("Conversation cleared.");
        continue;
      }
      if (command === "/context") { showContext(); continue; }
      if (command === "/compact") {\n        try { await compactSession(); }\n        catch (error) { console.error("Compaction error: " + error.message); }\n        continue;\n      }\n      if (!input.trim()) continue;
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
