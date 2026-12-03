#!/usr/bin/env node
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { runAgent } from "./agent.mjs";
import { workspaceRoot } from "./tools.mjs";

const root = workspaceRoot();
const sessionId = crypto.createHash("sha256").update(root).digest("hex").slice(0, 24);
const stateDir = path.join(os.homedir(), ".rapid-agent", "sessions");
const sessionPath = path.join(stateDir, \`\${sessionId}.json\`);
await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
let messages = [];
try {
  const saved = JSON.parse(await fs.readFile(sessionPath, "utf8"));
  if (Array.isArray(saved.messages)) messages = saved.messages;
} catch (error) {
  if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
}

async function saveSession(nextMessages) {
  const temporary = \`\${sessionPath}.\${process.pid}.tmp\`;
  await fs.writeFile(temporary, JSON.stringify({ workspace: root, updatedAt: new Date().toISOString(), messages: nextMessages }, null, 2), { mode: 0o600 });
  await fs.rename(temporary, sessionPath);
  messages = nextMessages;
}

async function handlePrompt(prompt) {
  const result = await runAgent({ prompt, messages, onText: text => stdout.write(text) });
  await saveSession(result.messages);
  console.log(\`\nCompleted in \${result.turns} model turn(s).\`);
}

const prompt = process.argv.slice(2).join(" ").trim();
console.log(\`Coding Agent · GonkaRouter / DeepSeek\nWorkspace: \${root}\nSession: \${sessionId}\`);
console.log(messages.length ? "Restored previous conversation." : "New conversation.");
if (prompt) {
  try { await handlePrompt(prompt); }
  catch (error) { console.error(\`\nAgent error: \${error.message}\`); process.exitCode = 1; }
} else {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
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
      if (!input.trim()) continue;
      try { await handlePrompt(input); }
      catch (error) { console.error(\`Agent error: \${error.message}\`); }
    }
  } finally { rl.close(); }
}
