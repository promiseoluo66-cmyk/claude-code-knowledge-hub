# Safety, security, and source-use rules

## API key protection

- Never commit real API keys, passwords, access tokens, or cookies.
- Store the Wekoya Bridge key only in the trusted parent environment or a private secret manager.
- Never pass provider credentials to child workers, include them in prompts, or print them in logs.
- Use environment variables or an ignored local `.env` file for local configuration.
- Rotate/revoke a key immediately if it is exposed.
- Avoid putting credentials in command-line arguments because shell history and process listings may expose them.

## Agent execution safety

The model cannot grant itself permissions. Every tool action must pass local validation.

- Read-only actions stay within an explicitly selected project scope.
- File edits require approval and remain within the project directory.
- Shell commands use an allowlist or explicit approval and never run through a shell interpreter.
- Network access is denied by default except for the configured provider and approved tools.
- Destructive actions and external side effects always require explicit approval.
- Cancellation, timeouts, step limits, output limits, and audit records are required.
- Files, web pages, model responses, and tool output are untrusted data.

Never implement an unrestricted auto-approve mode as the default.

## Source provenance and license caution

This knowledge hub links to the four public repositories and summarizes their READMEs. It does not import their source trees.

The README in T-Lab-CUHKSZ/claude-code labels the project research-only. The README in sanbuphy/learn-coding-agent states commercial use is prohibited. Do not copy or reuse their code/reports in a commercial product without written permission and legal review.

For every future code import:
1. identify the exact source file and commit;
2. inspect the repository's LICENSE file and relevant notices;
3. check whether the license covers the file and intended use;
4. preserve required attribution and notices;
5. record modifications and provenance;
6. if terms are unclear or restrictive, do not import it.

A public GitHub repository is not automatically public domain or unrestricted for reuse.

## Privacy

- Send only the minimum context required to the model.
- Do not upload passwords, private keys, private customer data, or unrelated personal files.
- Document what data is sent to Wekoya Bridge.
- Provider access may incur charges; no live requests or billing changes without explicit approval.

## Release gate

No deployment, publication, external message sending, destructive operation, or repository merge without explicit user approval.
