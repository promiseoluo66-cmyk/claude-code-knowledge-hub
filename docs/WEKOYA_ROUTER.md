# Wekoya Bridge Router integration

## Purpose

Use the user's Wekoya Bridge account as the model provider for the independent coding-agent runtime. DeepSeek is selected through Bridge; this is **not** a direct DeepSeek API integration. The parent process brokers every request, and child workers never receive the Bridge credential.

## Verified API contract

Official documentation:
- Main docs: https://bridge.wekoya.tech/docs
- Quickstart: https://bridge.wekoya.tech/docs/start
- Tool calling: https://bridge.wekoya.tech/docs/tools
- Model catalogue: https://bridge.wekoya.tech/docs/models
- DeepSeek model list and prices: https://bridge.wekoya.tech/models/deepseek

Verified settings:
- Base URL: `https://wekoya-api.wekoya.tech/v1`
- Request: `POST /chat/completions`
- Full URL: `https://wekoya-api.wekoya.tech/v1/chat/completions`
- Authentication: `Authorization: Bearer <WEKOYA_API_KEY>`
- Request format: OpenAI Chat Completions JSON
- Response text: `choices[0].message.content`
- Model catalogue: public `GET /v1/models`; no key is needed to read the catalogue.
- Tool calling: Bridge supports OpenAI-format tool calls; model metadata exposes `wekoya.tools`.

## Model selection

The documented DeepSeek model chosen as the default is:

- Model ID: `deepseek-v4-flash`
- Display name: DeepSeek V4 Flash 0731
- Tool calling: supported
- Reasoning: supported
- Context window: 1,048,576 tokens
- Published price snapshot (25 November 2026): ₦110 per million input tokens and ₦330 per million output tokens.

Prices and availability can change. Check the live public catalogue and model-status endpoint before a live request. Do not assume a documented price is a free allowance. Bridge charges against the user's naira balance.

## Environment

The tracked `.env.example` contains placeholders only:

```env
WORKER_PROVIDER=wekoya
WEKOYA_API_KEY=
WEKOYA_BASE_URL=https://wekoya-api.wekoya.tech/v1
WEKOYA_MODEL=deepseek-v4-flash
```

Set the real key only in the trusted parent environment or a secret manager. Never commit it, place it in a child-worker environment, include it in prompts, or print it in logs. The key is not required to read the public model catalogue.

GonkaRouter remains available as an optional backend with `WORKER_PROVIDER=gonka`.

## Runtime behavior and safeguards

- The parent broker fixes the provider, endpoint, and model. Child workers cannot override them.
- The parent adds the system instruction and sends bounded user/assistant messages.
- Existing role-specific output-token limits and the eight-call per-worker budget remain enforced.
- HTTPS-only endpoint validation, secret-like input/output scanning, cancellation, retry handling, and response validation remain in force.
- The broker uses non-streaming Chat Completions for compatibility with its current request/response envelope. Bridge documents a 25-second maximum for non-streaming requests, so Wekoya requests are hard-capped at 25,000 ms. Long-running streamed inference is a separate future enhancement; do not silently increase this timeout.
- Model output is untrusted. It does not itself execute tools. The existing child-side allowlist and role permissions remain the authority.

## Tests and live verification

Mocked tests verify endpoint construction, Bearer authentication, model selection, response normalization, malformed-response rejection, timeout limits, and credential isolation. These tests make no network request and spend no credits.

No live request has been made. Before live verification:
1. The owner stores the key privately as `WEKOYA_API_KEY`.
2. Confirm the key is allowed to use `deepseek-v4-flash` and check the account balance/pricing.
3. Obtain explicit approval for one non-sensitive prompt.
4. Record the returned model and usage/cost without logging the key or sensitive prompt data.

Do not activate billing, top up, or make a live request without the owner's explicit approval.
