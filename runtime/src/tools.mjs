import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { approveCommand, isDangerousCommand } from "./permissions.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(process.env.AGENT_WORKSPACE ?? process.cwd());
const IGNORED_DIRS = new Set([".git", "node_modules", "dist", "build", ".next", "coverage"]);

function isSensitiveWorkspaceFile(target) {
  const relative = path.relative(ROOT, target).toLowerCase();
  const segments = relative.split(path.sep);
  const base = segments.at(-1) || "";
  if (segments.some(segment => [".ssh", ".aws", ".azure", ".gnupg"].includes(segment))) return true;
  if (base === ".env" || base.startsWith(".env.")) return true;
  if ([".npmrc", ".pypirc", ".netrc", "credentials", "credentials.json", "secrets.json"].includes(base)) return true;
  if (/^(id_rsa|id_dsa|id_ecdsa|id_ed25519)$/.test(base)) return true;
  if (/\.(pem|key|p12|pfx|keystore)$/.test(base)) return true;
  if (/^service-account.*\.json$/.test(base)) return true;
  return false;
}

async function safePath(input, { allowMissing = false } = {}) {
  const candidate = path.resolve(ROOT, input || ".");
  if (candidate !== ROOT && !candidate.startsWith(ROOT + path.sep)) {
    throw new Error("Path is outside the selected workspace.");
  }
  let real;
  try {
    real = await fs.realpath(candidate);
  } catch (error) {
    if (!allowMissing || error.code !== "ENOENT") throw error;
    let ancestor = path.dirname(candidate);
    const missing = [path.basename(candidate)];
    while (true) {
      try {
        const resolvedAncestor = await fs.realpath(ancestor);
        if (resolvedAncestor !== ROOT && !resolvedAncestor.startsWith(ROOT + path.sep)) {
          throw new Error("Path resolves outside the selected workspace.");
        }
        real = path.join(resolvedAncestor, ...missing.reverse());
        break;
      } catch (ancestorError) {
        if (ancestorError.code !== "ENOENT") throw ancestorError;
        const parent = path.dirname(ancestor);
        if (parent === ancestor) throw new Error("No existing workspace parent was found.");
        missing.push(path.basename(ancestor));
        ancestor = parent;
      }
    }
  }
  if (real !== ROOT && !real.startsWith(ROOT + path.sep)) {
    throw new Error("Path resolves outside the selected workspace.");
  }
  return real;
}

async function syncDirectory(directory) {
  let handle;
  try {
    handle = await fs.open(directory, "r");
    await handle.sync();
  } catch (error) {
    const unsupportedOnWindows = process.platform === "win32" &&
      ["EACCES", "EISDIR", "EINVAL", "ENOTSUP", "EPERM"].includes(error.code);
    if (!unsupportedOnWindows) {
      throw new Error("Unable to sync the workspace directory after file replacement: " + error.message, { cause: error });
    }
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function atomicWrite(target, content) {
  const directory = path.dirname(target);
  const temporary = path.join(directory, `.agent-tmp-${process.pid}-${crypto.randomUUID()}`);
  let mode = 0o600;
  try {
    const existing = await fs.stat(target);
    mode = isSensitiveWorkspaceFile(target) ? 0o600 : existing.mode & 0o777;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  let handle;
  try {
    handle = await fs.open(temporary, "wx", mode);
    await handle.writeFile(content, "utf8");
    await handle.chmod(mode);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(temporary, target);
    await syncDirectory(directory);
  } finally {
    await handle?.close().catch(() => {});
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}


function applyUnifiedHunks(original, patch) {
  if (typeof patch !== "string" || !patch.trim() || patch.length > 512 * 1024) throw new Error("Patch must be non-empty text no larger than 512 KB.");
  const newline = original.includes("\r\n") ? "\r\n" : "\n";
  const finalNewline = original.endsWith("\n");
  const source = original.replace(/\r\n/g, "\n").split("\n");
  if (finalNewline) source.pop();
  const lines = patch.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.some(line => line.startsWith("--- ") || line.startsWith("+++ "))) throw new Error("Only single-file hunk patches are supported; omit file headers.");
  const pattern = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/;
  const hunks = [];
  for (let i = 0; i < lines.length;) {
    const m = pattern.exec(lines[i]);
    if (!m) throw new Error("Malformed patch: expected a unified hunk header.");
    const oldStart = Number(m[1]), oldCount = m[2] === undefined ? 1 : Number(m[2]), newStart = Number(m[3]), newCount = m[4] === undefined ? 1 : Number(m[4]);
    i++;
    const ops = [];
    let oldSeen = 0, newSeen = 0;
    while (i < lines.length && !lines[i].startsWith("@@ ")) {
      const line = lines[i++], prefix = line[0];
      if (prefix === " ") { ops.push({ type: "context", text: line.slice(1) }); oldSeen++; newSeen++; }
      else if (prefix === "-") { ops.push({ type: "remove", text: line.slice(1) }); oldSeen++; }
      else if (prefix === "+") { ops.push({ type: "add", text: line.slice(1) }); newSeen++; }
      else throw new Error("Malformed patch: hunk lines must begin with space, +, or -.");
    }
    if (oldSeen !== oldCount || newSeen !== newCount) throw new Error("Malformed patch: hunk line counts do not match its header.");
    hunks.push({ oldStart, oldCount, newStart, newCount, ops });
  }
  if (!hunks.length) throw new Error("Patch contains no hunks.");
  let cursor = 0, previousEnd = 0;
  const output = [];
  for (const hunk of hunks) {
    const start = hunk.oldCount === 0 ? hunk.oldStart : hunk.oldStart - 1;
    if (start < cursor || start > source.length || start < previousEnd) throw new Error("Patch hunks overlap or point outside the current file.");
    output.push(...source.slice(cursor, start));
    const expectedNewStart = hunk.newCount === 0 ? output.length : output.length + 1;
    if (hunk.newStart !== expectedNewStart) throw new Error("Patch hunks have inconsistent new-file line numbers.");
    cursor = start;
    for (const op of hunk.ops) {
      if (op.type === "add") output.push(op.text);
      else {
        if (source[cursor] !== op.text) throw new Error("Patch context does not match the current file; reread it and generate a fresh patch.");
        if (op.type === "context") output.push(source[cursor]);
        cursor++;
      }
    }
    previousEnd = cursor;
  }
  output.push(...source.slice(cursor));
  const result = output.length === 0 ? "" : output.join(newline) + (finalNewline ? newline : "");
  if (result === original) throw new Error("Patch makes no changes.");
  return result;
}

export const toolDefinitions = [
  { name: "list_files", description: "List files and folders inside the workspace. Use a relative path.", input_schema: { type: "object", properties: { path: { type: "string", description: "Relative directory path; defaults to workspace root." } }, required: [] } },
  { name: "search_files", description: "Search text in workspace files. Skips dependency/build folders and limits results.", input_schema: { type: "object", properties: { query: { type: "string" }, path: { type: "string" }, max_results: { type: "integer" } }, required: ["query"] } },
  { name: "read_file", description: "Read a UTF-8 text file inside the workspace.", input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
  { name: "write_file", description: "Create or replace a UTF-8 text file inside the workspace. Existing files are not overwritten unless the user approves.", input_schema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" }, overwrite: { type: "boolean" } }, required: ["path", "content", "overwrite"] } },
  { name: "edit_file", description: "Replace one exact text occurrence in an existing workspace file. Requires interactive approval.", input_schema: { type: "object", properties: { path: { type: "string" }, old_text: { type: "string" }, new_text: { type: "string" } }, required: ["path", "old_text", "new_text"] } },
  { name: "apply_patch", description: "Apply a unified diff to one existing workspace file. Supply hunk headers and hunk lines only; exact context matching and interactive approval are required.", input_schema: { type: "object", properties: { path: { type: "string" }, patch: { type: "string" } }, required: ["path", "patch"] } },
  { name: "run_command", description: "Run one executable with argument array in the workspace. Requires explicit interactive approval; shell interpreters and destructive commands are blocked.", input_schema: { type: "object", properties: { command: { type: "string" }, args: { type: "array", items: { type: "string" } } }, required: ["command", "args"] } },
  { name: "git_status", description: "Read-only Git status for the workspace.", input_schema: { type: "object", properties: {}, required: [] } },
  { name: "git_diff", description: "Read-only Git diff. Set staged true to inspect staged changes.", input_schema: { type: "object", properties: { staged: { type: "boolean" } }, required: [] } },
  { name: "git_branch", description: "Read the current Git branch name.", input_schema: { type: "object", properties: {}, required: [] } },
  { name: "git_log", description: "Read recent Git commit history. Limit may be from 1 to 20.", input_schema: { type: "object", properties: { limit: { type: "integer" } }, required: [] } },
  { name: "git_commit", description: "Stage only the explicitly listed workspace paths and create a local Git commit. Requires explicit user approval. Does not push.", input_schema: { type: "object", properties: { message: { type: "string" }, paths: { type: "array", items: { type: "string" } } }, required: ["message", "paths"] } },
  { name: "read_project_memory", description: "Read the persistent project memory file at .agent/MEMORY.md.", input_schema: { type: "object", properties: {}, required: [] } },
  { name: "update_project_memory", description: "Replace the persistent project memory file. Requires explicit user approval.", input_schema: { type: "object", properties: { content: { type: "string" } }, required: ["content"] } },
  { name: "list_skills", description: "List project skills stored in .agent/skills/*/SKILL.md.", input_schema: { type: "object", properties: {}, required: [] } },
  { name: "read_skill", description: "Read a project skill by its directory name from .agent/skills.", input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } }
];

function validateToolInput(name, input) {
  const definition = toolDefinitions.find(tool => tool.name === name);
  if (!definition) throw new Error(`Unknown tool: ${name}`);
  const schema = definition.input_schema;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error(`Invalid arguments for ${name}: expected an object.`);
  }
  const properties = schema.properties || {};
  const unknown = Object.keys(input).filter(key => !Object.hasOwn(properties, key));
  if (unknown.length) throw new Error(`Invalid arguments for ${name}: unknown field(s): ${unknown.join(", ")}.`);
  for (const key of schema.required || []) {
    if (!Object.hasOwn(input, key)) throw new Error(`Invalid arguments for ${name}: missing required field "${key}".`);
  }
  for (const [key, value] of Object.entries(input)) {
    const rule = properties[key];
    const valid = rule.type === "string" ? typeof value === "string"
      : rule.type === "boolean" ? typeof value === "boolean"
      : rule.type === "integer" ? Number.isInteger(value)
      : rule.type === "number" ? typeof value === "number" && Number.isFinite(value)
      : rule.type === "array" ? Array.isArray(value) && (!rule.items || value.every(item =>
        rule.items.type === "string" ? typeof item === "string" :
        rule.items.type === "integer" ? Number.isInteger(item) : true))
      : rule.type === "object" ? value !== null && typeof value === "object" && !Array.isArray(value)
      : true;
    if (!valid) throw new Error(`Invalid arguments for ${name}: field "${key}" must be ${rule.type}.`);
  }
}

async function requestApproval(command, approvalCallback) {
  if (isDangerousCommand(command)) return { approved: false, reason: "Blocked by the safety policy." };
  if (typeof approvalCallback === "function") return approvalCallback(command);
  return approveCommand(command);
}

export async function executeTool(name, input, context = {}) {
  validateToolInput(name, input);
  if (name === "list_files") {
    const target = await safePath(input.path || ".");
    const entries = await fs.readdir(target, { withFileTypes: true });
    return entries.map(e => ({ name: e.name, type: e.isDirectory() ? "directory" : e.isSymbolicLink() ? "symlink" : "file" }));
  }
  if (name === "read_file") {
    const target = await safePath(input.path);
    const stat = await fs.stat(target);
    if (!stat.isFile()) throw new Error("Read target must be a regular file.");
    if (stat.size > 2 * 1024 * 1024) throw new Error("File exceeds the 2 MB read limit; use search_files or a smaller file.");
    if (isSensitiveWorkspaceFile(target)) {
      const approval = await requestApproval("READ SENSITIVE FILE " + path.relative(ROOT, target), context.approve);
      if (!approval.approved) return approval;
    }
    return await fs.readFile(target, "utf8");
  }
  if (name === "search_files") {
    if (typeof input.query !== "string" || !input.query.trim()) throw new Error("Search query cannot be empty.");
    const start = await safePath(input.path || ".");
    const max = Math.max(1, Math.min(Number(input.max_results) || 50, 200));
    const results = [];
    let visited = 0;
    async function walk(dir) {
      if (results.length >= max || visited >= 5000) return;
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (results.length >= max || visited >= 5000) break;
        if (entry.isSymbolicLink()) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!IGNORED_DIRS.has(entry.name)) await walk(full);
        } else if (entry.isFile()) {
          if (isSensitiveWorkspaceFile(full)) continue;
          visited++;
          const stat = await fs.stat(full);
          if (stat.size > 1024 * 1024) continue;
          const text = await fs.readFile(full, "utf8").catch(() => "");
          const lines = text.split(/\r?\n/);
          lines.forEach((line, index) => {
            if (line.toLowerCase().includes(input.query.toLowerCase()) && results.length < max) {
              results.push({ path: path.relative(ROOT, full), line: index + 1, text: line.slice(0, 500) });
            }
          });
        }
      }
    }
    await walk(start);
    return { results, filesVisited: visited, truncated: visited >= 5000 || results.length >= max };
  }
  if (name === "write_file") {
    if (typeof input.content !== "string" || input.content.length > 2 * 1024 * 1024) throw new Error("File content must be text no larger than 2 MB.");
    const target = await safePath(input.path, { allowMissing: true });
    const sensitive = isSensitiveWorkspaceFile(target);
    if (!input.overwrite) {
      if (sensitive) {
        const approval = await requestApproval("CREATE SENSITIVE FILE " + path.relative(ROOT, target), context.approve);
        if (!approval.approved) return approval;
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      const handle = await fs.open(target, "wx", sensitive ? 0o600 : 0o666).catch(error => {
        if (error.code === "EEXIST") throw new Error("File already exists. Read it first and explicitly request overwrite.");
        throw error;
      });
      try {
        await handle.writeFile(input.content, "utf8");
        if (sensitive) await handle.chmod(0o600);
        await handle.sync();
      } finally { await handle.close(); }
    } else {
      const approval = await requestApproval(`OVERWRITE FILE ${path.relative(ROOT, target)}`, context.approve);
      if (!approval.approved) return approval;
      await fs.mkdir(path.dirname(target), { recursive: true });
      await atomicWrite(target, input.content);
    }
    return { success: true, path: path.relative(ROOT, target) };
  }
  if (name === "edit_file") {
    if (typeof input.old_text !== "string" || !input.old_text) throw new Error("old_text must be a non-empty exact string.");
    const target = await safePath(input.path);
    const original = await fs.readFile(target, "utf8");
    const first = original.indexOf(input.old_text);
    if (first < 0) throw new Error("The exact text to replace was not found; reread the file before editing.");
    if (original.indexOf(input.old_text, first + input.old_text.length) >= 0) throw new Error("The exact text occurs more than once; provide a more specific match.");
    const approval = await requestApproval(`EDIT FILE ${path.relative(ROOT, target)}`, context.approve);
    if (!approval.approved) return approval;
    await atomicWrite(target, original.slice(0, first) + input.new_text + original.slice(first + input.old_text.length));
    return { success: true, path: path.relative(ROOT, target) };
  }
  if (name === "apply_patch") {
    const target = await safePath(input.path);
    const stat = await fs.stat(target);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw new Error("Patch target must be a regular file no larger than 2 MB.");
    const original = await fs.readFile(target, "utf8");
    const updated = applyUnifiedHunks(original, input.patch);
    const approval = await requestApproval("APPLY PATCH TO FILE " + path.relative(ROOT, target), context.approve);
    if (!approval.approved) return approval;
    if (await fs.readFile(target, "utf8") !== original) throw new Error("File changed while approval was pending; reread it and retry.");
    await atomicWrite(target, updated);
    return { success: true, path: path.relative(ROOT, target) };
  }
  if (name === "run_command") {
    if (typeof input.command !== "string" || !Array.isArray(input.args) || input.args.some(a => typeof a !== "string")) {
      throw new Error("Invalid command input.");
    }
    const executable = path.basename(input.command).toLowerCase();
    if (["sh", "bash", "zsh", "fish", "cmd", "powershell", "pwsh"].includes(executable)) {
      throw new Error("Shell interpreters are disabled. Run a specific executable with explicit arguments.");
    }
    const commandLine = [input.command, ...input.args].join(" ");
    // Enforce the denylist before consulting any approval callback. A caller-provided
    // callback is an approval mechanism, not permission to override hard safety blocks.
    if (isDangerousCommand(commandLine)) throw new Error("Command blocked by the safety policy.");
    // Display the exact argv structure. Joining arguments with spaces can make a
    // single argument look like several different arguments in the approval prompt.
    const approvalRequest = [
      "EXECUTE COMMAND",
      "Executable: " + JSON.stringify(input.command),
      "Arguments: " + JSON.stringify(input.args)
    ].join("\n");
    const approval = await requestApproval(approvalRequest, context.approve);
    if (!approval.approved) return approval;
    const result = await execFileAsync(input.command, input.args, { cwd: ROOT, timeout: 120000, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
    return { stdout: result.stdout, stderr: result.stderr, exitCode: 0 };
  }
  if (name === "read_project_memory") {
    const memoryPath = path.join(ROOT, ".agent", "MEMORY.md");
    try { return await fs.readFile(await safePath(path.relative(ROOT, memoryPath)), "utf8"); }
    catch (error) { if (error.code === "ENOENT") return "No project memory has been saved yet."; throw error; }
  }
  if (name === "update_project_memory") {
    if (typeof input.content !== "string" || input.content.length > 256 * 1024) throw new Error("Project memory must be text no larger than 256 KB.");
    const memoryPath = await safePath(".agent/MEMORY.md", { allowMissing: true });
    const approval = await requestApproval("UPDATE PROJECT MEMORY (.agent/MEMORY.md)", context.approve);
    if (!approval.approved) return approval;
    await fs.mkdir(path.dirname(memoryPath), { recursive: true });
    await atomicWrite(memoryPath, input.content);
    return { success: true, path: ".agent/MEMORY.md" };
  }
  if (name === "list_skills") {
    const skillsPath = await safePath(".agent/skills", { allowMissing: true });
    const entries = await fs.readdir(skillsPath, { withFileTypes: true }).catch(error => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    const skills = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const skillFile = path.join(skillsPath, entry.name, "SKILL.md");
      try {
        await safePath(path.relative(ROOT, skillFile));
        skills.push(entry.name);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
    return skills;
  }
  if (name === "read_skill") {
    if (typeof input.name !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.name)) throw new Error("Invalid skill name.");
    const skillPath = await safePath(".agent/skills/" + input.name + "/SKILL.md");
    const stat = await fs.stat(skillPath);
    if (stat.size > 65536) throw new Error("Skill file exceeds the 64 KB limit.");
    return await fs.readFile(skillPath, "utf8");
  }
  if (name === "git_branch") {
    const result = await execFileAsync("git", ["branch", "--show-current"], { cwd: ROOT, timeout: 15000 });
    return result.stdout.trim();
  }
  if (name === "git_log") {
    const limit = Math.max(1, Math.min(Number(input.limit) || 10, 20));
    const result = await execFileAsync("git", ["log", "-n", String(limit), "--oneline", "--decorate"], { cwd: ROOT, timeout: 15000, maxBuffer: 512 * 1024 });
    return result.stdout;
  }
  if (name === "git_commit") {
    if (typeof input.message !== "string" || !input.message.trim() || input.message.length > 200) {
      throw new Error("Commit message must contain 1 to 200 characters.");
    }
    if (!Array.isArray(input.paths) || input.paths.length < 1 || input.paths.length > 100 || input.paths.some(item => typeof item !== "string" || !item.trim())) {
      throw new Error("List 1 to 100 explicit workspace-relative paths to stage.");
    }
    const paths = [];
    for (const item of input.paths) {
      const target = await safePath(item);
      const relative = path.relative(ROOT, target);
      if (relative === ".git" || relative.startsWith(".git" + path.sep)) throw new Error("Git metadata cannot be staged by the agent.");
      if (!(await fs.stat(target)).isFile()) throw new Error("Only explicit file paths can be staged; directories and workspace-wide staging are not allowed.");
      paths.push(relative);
    }
    const uniquePaths = [...new Set(paths)];
    const approval = await requestApproval("GIT COMMIT: " + input.message + " | stage only: " + uniquePaths.join(", "), context.approve);
    if (!approval.approved) return approval;
    await execFileAsync("git", ["add", "--", ...uniquePaths], { cwd: ROOT, timeout: 30000 });
    const result = await execFileAsync("git", ["commit", "-m", input.message], { cwd: ROOT, timeout: 30000, maxBuffer: 1024 * 1024 });
    return { success: true, stdout: result.stdout, stderr: result.stderr };
  }
  if (name === "git_status" || name === "git_diff") {
    const args = name === "git_status" ? ["status", "--short", "--branch"] : ["diff", ...(input.staged ? ["--cached"] : [])];
    const result = await execFileAsync("git", args, { cwd: ROOT, timeout: 15000, maxBuffer: 1024 * 1024 });
    return result.stdout;
  }
  throw new Error(`Unknown tool: ${name}`);
}

export function workspaceRoot() { return ROOT; }
