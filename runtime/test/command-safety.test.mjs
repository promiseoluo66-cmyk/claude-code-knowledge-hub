import test from "node:test";
import assert from "node:assert/strict";
import { executeTool } from "../src/tools.mjs";

test("run_command rejects blocked operations before a permissive approval callback", async () => {
  const approvals = [];
  const approve = async operation => {
    approvals.push(operation);
    return { approved: true };
  };

  await assert.rejects(
    executeTool("run_command", { command: "git", args: ["push", "origin", "main"] }, { approve }),
    /blocked by the safety policy/i
  );
  await assert.rejects(
    executeTool("run_command", { command: "npm", args: ["publish"] }, { approve }),
    /blocked by the safety policy/i
  );
  await assert.rejects(
    executeTool("run_command", { command: "wrangler", args: ["deploy"] }, { approve }),
    /blocked by the safety policy/i
  );

  assert.deepEqual(approvals, [], "dangerous commands must not reach user approval");
});

test("run_command still requires approval for an ordinary executable", async () => {
  const result = await executeTool("run_command", { command: "node", args: ["--version"] }, {});
  assert.equal(result.approved, false);
  assert.match(result.reason, /approval is required/i);
});
