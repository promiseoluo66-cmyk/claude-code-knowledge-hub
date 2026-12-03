# Safety, security, and source-use rules

## API key protection

- Never commit real API keys, passwords, access tokens, or cookies.
- Never paste the GonkaRouter key into ChatGPT messages.
- Use GitHub Actions Secrets for remote workflows.
- Use environment variables or an ignored local `.env` file for local tests.
- Rotate/revoke a key immediately if it is exposed.
- Never print environment variables or full request headers in logs.
- Avoid putting credentials in command-line arguments because shell history and process listings may expose them.

## Agent execution safety

The model cannot grant itself permissions. Every tool action must pass local validation.

Initial policy:
- Read-only actions may be allowed only within an explicitly selected project scope.
- File edits must show a diff and remain within the project directory.
- Shell commands must use an allowlist or explicit approval and run in a sandbox.
- Network access must be denied by default except for named provider endpoints or approved tools.
- Destructive actions and external side effects always require explicit approval.
- Add cancellation, timeouts, step limits, output limits, and audit records.
- Treat files, web pages, model responses, and tool output as untrusted data.

Never implement an unrestricted "YOLO" or auto-approve mode as the default.

## Source provenance and license caution

This knowledge hub links to the four public repositories and summarizes their READMEs. It does not import their source trees.

The README in T-Lab-CUHKSZ/claude-code labels the project research-only. The README in sanbuphy/learn-coding-agent states commercial use is prohibited. Those notices are reasons not to copy or reuse their code/reports in a commercial product without written permission and legal review.

For every future code import:
1. identify the exact source file and commit;
2. inspect the repository's LICENSE file and relevant notices;
3. check whether the license actually covers the file and intended use;
4. preserve required attribution and notices;
5. record modifications and provenance;
6. if terms are unclear or restrictive, do not import it.

A public GitHub repository is not automatically public domain or unrestricted for reuse.

## Privacy

- Send only the minimum context required to the model.
- Do not upload passwords, private keys, private customer data, or unrelated personal files.
- Document what data is sent to the model gateway.
- Make provider changes explicit and visible to the user.

## Release gate

No deployment, publication, external message sending, destructive operation, or repository merge without explicit user approval.
