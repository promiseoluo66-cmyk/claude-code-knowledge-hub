import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const DENIED = new Set(["rm", "rmdir", "del", "format", "shutdown", "reboot"]);

export function isDangerousCommand(command) {
  const first = command.trim().split(/\s+/)[0]?.split(/[\\/]/).pop()?.toLowerCase() ?? "";
  return DENIED.has(first) || /\b(rm\s+-rf|git\s+push|git\s+reset\s+--hard|drop\s+database)\b/i.test(command);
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
    const answer = await rl.question(`\nAllow this command?\n\n  ${command}\n\nType YES to run it: `);
    return answer === "YES"
      ? { approved: true }
      : { approved: false, reason: "User denied command execution." };
  } finally {
    rl.close();
  }
}
