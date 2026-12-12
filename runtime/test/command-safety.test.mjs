import test from "node:test";
import assert from "node:assert/strict";
import { executeTool } from "../src/tools.mjs";
import { isDangerousCommand } from "../src/permissions.mjs";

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

test("hard command denylist handles global CLI options and deployment flags", () => {
  const blocked = [
    "git -C project push origin main",
    "git --git-dir=/tmp/repo -c core.sshCommand=ssh push",
    "git reset --hard HEAD",
    "git clean -fd",
    "git checkout -- tracked.txt",
    "npm --workspace app publish",
    "wrangler --config worker.toml deploy",
    "docker --context remote push image",
    "gh --repo owner/repo release create v1"
  ];
  for (const command of blocked) {
    assert.equal(isDangerousCommand(command), true, command);
  }
});

test("hard command denylist does not block harmless inspection commands", () => {
  const allowed = [
    "git -C project status --short",
    "npm --workspace app test",
    "wrangler dev",
    "docker ps",
    "gh issue list"
  ];
  for (const command of allowed) {
    assert.equal(isDangerousCommand(command), false, command);
  }
});

test("run_command approval shows executable and arguments without losing argument boundaries", async () => {
  let approvalRequest;
  const result = await executeTool("run_command", {
    command: "node",
    args: ["--eval", "console.log('hello world')"]
  }, {
    approve: async operation => {
      approvalRequest = operation;
      return { approved: false, reason: "denied in test" };
    }
  });

  assert.equal(result.approved, false);
  assert.equal(result.reason, "denied in test");
  assert.equal(
    approvalRequest,
    [
      "EXECUTE COMMAND",
      'Executable: "node"',
      "Arguments: " + JSON.stringify(["--eval", "console.log('hello world')"])
    ].join("\n")
  );
});

test("native tools reject missing, mistyped, and unexpected arguments before execution", async () => {
  await assert.rejects(
    executeTool("read_file", {}),
    /missing required field "path"/i
  );
  await assert.rejects(
    executeTool("list_files", { path: 42 }),
    /field "path" must be string/i
  );
  await assert.rejects(
    executeTool("run_command", { command: "node", args: ["--version", 7] }),
    /field "args" must be array/i
  );
  await assert.rejects(
    executeTool("git_status", { command: "git push" }),
    /unknown field.*command/i
  );
});
