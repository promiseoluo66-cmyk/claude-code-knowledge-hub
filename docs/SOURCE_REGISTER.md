# Source register and comparison

This register records the four repositories supplied by the project owner. It summarizes their own README claims and links to the originals. It does not certify that every README claim is accurate.

## 1. JrCx7scC/claude-code-source

- URL: https://github.com/JrCx7scC/claude-code-source
- README describes it as a restoration of the Claude Code npm package source.
- It claims recovery of source-map content, native modules for several platforms, internal package integrations, CLI tools, MCP, skills, sub-agents, permissions, and feature flags.
- Its README gives Bun-based commands such as `bun install`, `bun run start`, and `bun run mcp`.
- **How to learn from it:** breadth of a mature CLI agent, provider adapters, native capability boundaries, and how many subsystems must cooperate.
- **Caution:** README claims should be independently verified. Do not assume restored code is identical to upstream or safe to run.

## 2. T-Lab-CUHKSZ/claude-code

- URL: https://github.com/T-Lab-CUHKSZ/claude-code
- README describes a buildable research fork based on a public source snapshot and a reconstructed Bun build system.
- It documents reconstructed package configuration, build scripts, compatibility stubs, source fixes, architecture areas, and feature flags.
- It explicitly labels the project **research only**.
- **How to learn from it:** reconstructing a build system, identifying missing dependencies, separating real implementations from stubs, and documenting reproducibility.
- **Caution:** do not reuse its code or restricted material in commercial work unless the owner provides clear permission and the legal status is checked.

## 3. oboard/claude-code-rev

- URL: https://github.com/oboard/claude-code-rev
- README describes a restored source tree with compatibility shims and degraded implementations where original modules could not be recovered.
- It reports a runnable Bun development path and documents a multi-provider path, including GitHub Models and GitHub Copilot.
- It explicitly warns that restoration-time fallbacks may behave differently from the original.
- **How to learn from it:** honest capability ledgers, provider abstraction, fallback labeling, and separating validated behavior from placeholders.
- **Caution:** verify every advertised provider and feature against the actual code and tests before relying on it.

## 4. sanbuphy/learn-coding-agent

- Supplied URL: https://github.com/sanbuphy/claude-code-source-code
- Current canonical URL: https://github.com/sanbuphy/learn-coding-agent
- README describes an educational architecture-study repository with multilingual reports and directory/architecture references.
- Topics include telemetry/privacy, feature flags, remote control, tool permissions, sub-agents, and progressive harness mechanisms.
- Its README explicitly says **commercial use is prohibited**.
- **How to learn from it:** conceptual maps and research questions for understanding the agent harness.
- **Caution:** do not copy its code, reports, or restricted content into a commercial product without explicit permission.

## Comparison

| Repository | Main value | Main limitation to remember |
|---|---|---|
| JrCx7scC | Broad restored implementation and native integrations | Restoration claims need verification |
| T-Lab | Reconstructed build system and explicit stub inventory | Research-only notice |
| oboard | Runnable restoration and provider work | Shims/degraded behavior remain |
| sanbuphy | Architecture study and analysis reports | Commercial-use prohibition |

## Recommended study order

1. Read the sanbuphy architecture index for vocabulary and subsystem boundaries; do not copy its report text.
2. Read the oboard README to understand the difference between restored behavior and compatibility shims.
3. Read the T-Lab README to understand build reconstruction and missing-module accounting.
4. Use JrCx7scC as a breadth checklist for subsystems, then verify specific claims from source and tests.

## Evidence discipline

For every future technical conclusion, record:
- source URL and exact file/path;
- branch, tag, or commit inspected;
- whether the claim comes from documentation, code, or a passing test;
- whether it is original, restored, stubbed, or unknown;
- license/permission status.

Do not treat README marketing claims as test evidence.
