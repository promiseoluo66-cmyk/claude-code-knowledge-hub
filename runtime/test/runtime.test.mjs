import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { isDangerousCommand } from "../src/permissions.mjs";
import { executeTool } from "../src/tools.mjs";

const temp = path.join(process.cwd(), "test", ".runtime-test-workspace");

test("blocks common destructive commands", () => {
  assert.equal(isDangerousCommand("rm -rf /"), true);
  assert.equal(isDangerousCommand("git push origin main"), true);
  assert.equal(isDangerousCommand("npm test"), false);
});

test("rejects workspace path traversal", async () => {
  await assert.rejects(() => executeTool("read_file", { path: "../../etc/passwd" }), /outside the selected workspace/);
});

test("rejects shell interpreters even when arguments are supplied", async () => {
  await assert.rejects(() => executeTool("run_command", { command: "bash", args: ["-c", "echo unsafe"] }), /Shell interpreters are disabled/);
});

test("creates nested files, reads them and searches content", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  try {
    const relative = path.relative(process.cwd(), path.join(temp, "nested", "sample.txt"));
    await executeTool("write_file", { path: relative, content: "alpha\nbeta target\ngamma", overwrite: false });
    assert.equal(await executeTool("read_file", { path: relative }), "alpha\nbeta target\ngamma");
    const result = await executeTool("search_files", { query: "beta target", path: path.relative(process.cwd(), temp) });
    assert.equal(result.results.length, 1);
    assert.equal(result.results[0].line, 2);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test("rejects symlinks that escape the workspace", async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await fs.mkdir(temp, { recursive: true });
  try {
    const outside = path.join(path.dirname(process.cwd()), "outside-workspace-test.txt");
    await fs.writeFile(outside, "outside");
    const link = path.join(temp, "escape-link");
    await fs.symlink(outside, link);
    const relative = path.relative(process.cwd(), link);
    await assert.rejects(() => executeTool("read_file", { path: relative }), /outside the selected workspace/);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
    await fs.rm(path.join(path.dirname(process.cwd()), "outside-workspace-test.txt"), { force: true });
  }
});

test("unknown tools fail closed", async () => {
  await assert.rejects(() => executeTool("unknown", {}), /Unknown tool/);
});
