import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const DENIED = new Set(["rm", "rmdir", "del", "format", "shutdown", "reboot", "mkfs", "dd", "diskpart", "diskutil", "sudo", "su"]);

export function isDangerousCommand(command) {
  const normalized = command.trim().replace(/\\\\/g, "/").replace(/\\s+/g, " ").toLowerCase();
  const first = normalized.split(" ")[0]?.split("/").pop() ?? "";
  if (DENIED.has(first)) return true;
  const blockedPatterns = [
    /(^|\\s)git(?:\\s+-c\\s+\\S+|\\s+-c\\s+\\S+|\\s+-c\\s+\\S+)*\\s+push\\b/,
    /(^|\\s)git(?:\\s+-c\\s+\\S+|\\s+-c\\s+\\S+|\\s+-c\\s+\\S+)*\\s+reset\\s+--hard\\b/,
    /(^|\\s)git\\s+clean\\s+-[^\\s]*f/,
    /(^|\\s)git\\s+branch\\s+-D\\b/,
    /(^|\\s)git\\s+(checkout\\s+--|restore\\s+--worktree)\\b/,
    /(^|\\s)(npm|pnpm|yarn)\\s+publish\\b/,
    /(^|\\s)(wrangler|vercel|firebase)\\s+deploy\\b/,
    /(^|\\s)docker\\s+push\\b/,
    /(^|\\s)gh\\s+release\\s+create\\b/
  ];
  return blockedPatterns.some(pattern => pattern.test(normalized));
}

export async function approveCommand(command) {
  if (isDangerousCommand(command)) {
    return { approved: false, reason: "Blocked by the safety policy." };
  }
  if (!process.stdin.isTTY) {
    return { approved: false, reason: "Interactive approval is required; command was not run." };
  }
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = await rl.question(`\\nAllow this operation?\\n\\n  ${command}\\n\\nType YES to run it: `);
    return answer === "YES"
      ? { approved: true }
      : { approved: false, reason: "User denied the operation." };
  } finally {
    rl.close();
  }
}
