#!/usr/bin/env node
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { runAgent } from "./agent.mjs";
import { workspaceRoot } from "./tools.mjs";

const prompt = process.argv.slice(2).join(" ").trim();
console.log(`Coding Agent · GonkaRouter / DeepSeek\nWorkspace: ${workspaceRoot()}\n`);
if (prompt) {
  try {
    const result = await runAgent({ prompt, onText: text => stdout.write(text + "\n") });
    console.log(`\nCompleted in ${result.turns} model turn(s).`);
  } catch (error) {
    console.error(`\nAgent error: ${error.message}`);
    process.exitCode = 1;
  }
} else {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    while (true) {
      const input = await rl.question("\nYou> ");
      if (["exit", "quit"].includes(input.trim().toLowerCase())) break;
      if (!input.trim()) continue;
      try {
        const result = await runAgent({ prompt: input, onText: text => stdout.write(text + "\n") });
        console.log(`\nCompleted in ${result.turns} model turn(s).`);
      } catch (error) { console.error(`Agent error: ${error.message}`); }
    }
  } finally { rl.close(); }
}
