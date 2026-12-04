import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const DENIED = new Set(["rm", "rmdir", "del", "format", "shutdown", "reboot", "mkfs", "dd", "diskpart", "diskutil", "sudo", "su"]);

export function isDangerousCommand(command) {
  const normalized = command.trim().replace(/\\/g, "/").replace(/\\s+/g, " ").toLowerCase();
  const tokens = normalized.split(" ").filter(Boolean);
  const executable = tokens[0]?.split("/").pop() ?? "";

  if (DENIED.has(executable)) return true;

  // Git accepts global options before its subcommand. Skip options and their
  // values so "git -C repo -c key=value push" cannot evade the hard denylist.
  if (executable === "git") {
    let index = 1;
    while (index < tokens.length) {
      const token = tokens[index];
      if (["-c", "-C", "--git-dir", "--work-tree", "--namespace", "--exec-path"].includes(token)) {
        index += 2;
        continue;
      }
      if (["--git-dir=", "--work-tree=", "--namespace=", "--exec-path="].some(prefix => token.startsWith(prefix))) {
        index++;
        continue;
      }
      if (token.startsWith("-")) {
        index++;
        continue;
      }
      const subcommand = token;
      const rest = tokens.slice(index + 1);
      if (subcommand === "push") return true;
      if (subcommand === "reset" && rest.includes("--hard")) return true;
      if (subcommand === "clean" && rest.some(arg => /^-[a-z]*f[a-z]*$/i.test(arg))) return true;
      if (subcommand === "branch" && rest.some(arg => ["-d", "-D", "--delete"].includes(arg))) return true;
      if (subcommand === "checkout" && rest.includes("--")) return true;
      return false;
    }
  }

  if (["npm", "pnpm", "yarn"].includes(executable) && tokens.includes("publish")) return true;
  if (["wrangler", "vercel", "firebase"].includes(executable) && tokens.includes("deploy")) return true;
  if (executable === "docker" && tokens.includes("push")) return true;
  if (executable === "gh" && tokens.includes("release") && tokens.includes("create")) return true;
  return false;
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
    const answer = await rl.question("\nAllow this operation?\n\n  " + command + "\n\nType YES to run it: ");
    return answer === "YES"
      ? { approved: true }
      : { approved: false, reason: "User denied the operation." };
  } finally {
    rl.close();
  }
}
