import test from "node:test";
import assert from "node:assert/strict";
import { isDangerousCommand } from "../src/permissions.mjs";
import { executeTool } from "../src/tools.mjs";

test("blocks common destructive commands", () => {
  assert.equal(isDangerousCommand("rm -rf /"), true);
  assert.equal(isDangerousCommand("git push origin main"), true);
  assert.equal(isDangerousCommand("npm test"), false);
});

test("rejects workspace path traversal", async () => {
  await assert.rejects(() => executeTool("read_file", { path: "../../etc/passwd" }), /outside the selected workspace/);
});

test("unknown tools fail closed", async () => {
  await assert.rejects(() => executeTool("unknown", {}), /Unknown tool/);
});
