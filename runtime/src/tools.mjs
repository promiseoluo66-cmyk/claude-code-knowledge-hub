import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { approveCommand } from "./permissions.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(process.env.AGENT_WORKSPACE ?? process.cwd());

function resolveWorkspacePath(input) {
  const resolved = path.resolve(ROOT, input || ".");
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    throw new Error("Path is outside the selected workspace.");
  }
  return resolved;
}

export const toolDefinitions = [
  { name: "list_files", description: "List files and folders inside the workspace. Use a relative path.", input_schema: { type: "object", properties: { path: { type: "string", description: "Relative directory path; defaults to workspace root." } }, required: [] } },
  { name: "read_file", description: "Read a UTF-8 text file inside the workspace.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "Create or replace a UTF-8 text file inside the workspace. Existing files are not overwritten unless the user has approved the operation in this session.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" }, overwrite: { type: "boolean" } }, required: ["path", "content", "overwrite"] } },
  { name: "run_command", description: "Run a command in the workspace. Every command requires explicit interactive user approval. Destructive commands are blocked.", input_schema: { type: "object", properties: { command: { type: "string", description: "Executable name, not a shell expression." }, args: { type: "array", items: { type: "string" } } }, required: ["command", "args"] } }
];

export async function executeTool(name, input) {
  if (name === "list_files") {
    const target = resolveWorkspacePath(input.path);
    const entries = await fs.readdir(target, { withFileTypes: true });
    return entries.map(e => ({ name: e.name, type: e.isDirectory() ? "directory" : "file" }));
  }
  if (name === "read_file") {
    return await fs.readFile(resolveWorkspacePath(input.path), "utf8");
  }
  if (name === "write_file") {
    const target = resolveWorkspacePath(input.path);
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (!input.overwrite) {
      const handle = await fs.open(target, "wx").catch(error => {
        if (error.code === "EEXIST") throw new Error("File already exists. Read it first and explicitly request overwrite.");
        throw error;
      });
      try { await handle.writeFile(input.content, "utf8"); } finally { await handle.close(); }
    } else {
      const approval = await approveCommand(`OVERWRITE FILE ${path.relative(ROOT, target)}`);
      if (!approval.approved) return approval;
      await fs.writeFile(target, input.content, "utf8");
    }
    return { success: true, path: path.relative(ROOT, target) };
  }
  if (name === "run_command") {
    if (typeof input.command !== "string" || !Array.isArray(input.args) || input.args.some(a => typeof a !== "string")) {
      throw new Error("Invalid command input.");
    }
    const commandLine = [input.command, ...input.args].join(" ");
    const approval = await approveCommand(commandLine);
    if (!approval.approved) return approval;
    const result = await execFileAsync(input.command, input.args, { cwd: ROOT, timeout: 120000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    return { stdout: result.stdout, stderr: result.stderr, exitCode: 0 };
  }
  throw new Error(`Unknown tool: ${name}`);
}

export function workspaceRoot() { return ROOT; }
