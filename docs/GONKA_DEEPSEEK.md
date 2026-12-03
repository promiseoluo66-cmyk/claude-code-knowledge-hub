# GonkaRouter + DeepSeek integration

## Purpose

Use the user's GonkaRouter account as a model provider for the agent's reasoning layer. The model is the **brain**: it proposes answers and structured tool calls. It does not independently receive machine permissions.

## Provider details to confirm

GonkaRouter documentation currently describes an OpenAI-compatible API.

- Base URL shown in the GonkaRouter integration guide: `https://api.gonkarouter.io/v1`
- Chat endpoint: `POST /chat/completions`
- Authentication: documentation shows `x-api-key` or `Authorization: Bearer`.
- Model IDs are case-sensitive. The guide lists DeepSeek model IDs; the exact available ID must be checked against the user's account and the live model list before use.

Official references:
- https://gonkarouter.io/docs
- https://gonkarouter.io/blog/get-gonkarouter-api-keys-to-access-top-ai-models
- General Gonka developer quickstart: https://gonka.ai/docs/developer/quickstart/

Do not confuse GonkaRouter with other independent Gonka brokers. Different gateways can have different hostnames, model catalogs, authentication rules, pricing, rate limits, and data policies.

## Environment variables

`.env.example` documents variable names only. A real key must be stored in a local environment or GitHub Actions secret, never in a tracked file.

- `GONKA_API_KEY` — private API key
- `GONKA_BASE_URL` — defaults to `https://api.gonkarouter.io/v1`
- `GONKA_MODEL` — exact model ID copied from the account's available model list

If the provider gives a different base URL, use the provider's own dashboard/docs, not a guessed endpoint.

## Local smoke test

Install dependencies:

```bash
pip install -r requirements.txt
```

Set environment variables in the terminal or hosting secret manager, then:

```bash
python -m src.brain --list-models
python -m src.brain --prompt "Reply with exactly: brain online"
```

The model-list command is the first check. Select a DeepSeek ID exactly as returned. The chat command then checks authentication, routing, model access, and response parsing.

## GitHub Actions secret setup

When ready to run a remote test:
1. Open this repository on GitHub.
2. Go to Settings → Secrets and variables → Actions.
3. Add repository secrets named `GONKA_API_KEY`, `GONKA_BASE_URL`, and `GONKA_MODEL`.
4. Add the real values directly in GitHub's secret form. Do not paste the key into a workflow YAML file, commit, issue, or ChatGPT message.
5. Run the provider smoke-test workflow only after confirming the account's pricing/free quota and model ID.

The workflow in this repository currently runs unit tests only; it does not call Gonka or spend tokens.

## Cost and privacy checks

Before any live request:
- check the router's current free allowance, token prices, rate limits, and billing requirements;
- send only non-sensitive test prompts;
- remember the gateway operator may process request and response content;
- set conservative output-token limits;
- never include secrets or private user files in smoke tests.

A free signup allowance is not a guarantee of unlimited free use.

## Why the code uses the OpenAI SDK

The provider advertises an OpenAI-compatible Chat Completions endpoint, so a standard OpenAI client can be configured with a custom base URL. This keeps the provider layer replaceable and avoids coupling the project to a single gateway SDK.

## Current status

The minimal client and tests are committed. A real provider test is **not yet verified** because the owner has not configured the router secret and confirmed the exact DeepSeek model ID. Never report the model as connected until a live request succeeds.
