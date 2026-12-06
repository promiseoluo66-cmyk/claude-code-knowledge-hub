# Wekoya Bridge Router integration

## Purpose

Wekoya Bridge is the runtime's **only** model provider. DeepSeek is selected through Bridge; this is not a direct DeepSeek API integration. The parent process brokers child-worker requests, and child workers never receive the Bridge credential.

## API contract

Official documentation:
- Main docs: https://bridge.wekoya.tech/docs
- Quickstart: https://bridge.wekoya.tech/docs/start
- Tool calling: https://bridge.wekoya.tech/docs/tools
- Model catalogue: https://bridge.wekoya.tech/docs/models
- DeepSeek models and pricing: https://bridge.wekoya.tech/models/deepseek

Configuration:
- Base URL: `https://wekoya-api.wekoya.tech/v1`
- Request: `POST /chat/completions`
- Authentication: `Authorization: Bearer <WEKOYA_API_KEY>`
- Request format: OpenAI Chat Completions JSON
- Response text: `choices[0].message.content`
- Tool calls: `choices[0].message.tool_calls`

## Model selection

Default model:
- Model ID: `deepseek-v4-flash`
- Display name: DeepSeek V4 Flash 0731
- Tool calling and reasoning: supported according to Bridge's model documentation.

Prices and availability can change. Check the live public catalogue and model status before a live request. Do not assume a documented price is a free allowance. Bridge requests may charge the account balance.

## Environment

The tracked `.env.example` contains placeholders only:

```env
WEKOYA_API_KEY=
WEKOYA_BASE_URL=https://wekoya-api.wekoya.tech/v1
WEKOYA_MODEL=deepseek-v4-flash
```

Set the real key only in the trusted parent environment or a secret manager. Never commit it, pass it to child workers, include it in prompts, or print it in logs. The runtime has no alternate provider or automatic fallback.

## Runtime safeguards

- The main agent uses streaming Chat Completions; the child-worker broker uses non-streaming Chat Completions.
- The parent broker fixes provider, endpoint, model, and authentication. Workers cannot override them.
- Role-specific output-token limits and the eight-call per-worker budget remain enforced.
- HTTPS-only endpoint validation, secret-like input/output scanning, cancellation, bounded retries, and response validation remain in force.
- Non-streaming worker requests are hard-capped at 25,000 ms.
- Model output is untrusted. It does not itself execute tools; child-side allowlists and role permissions remain authoritative.

## Tests and live verification

Mocked tests verify endpoint construction, Bearer authentication, model selection, response normalization, malformed-response rejection, timeout limits, streaming interruption, tool-call validation, cancellation, and credential isolation. These tests make no network request and spend no credits.

No live request has been made. Before live verification:
1. Store the key privately as `WEKOYA_API_KEY`.
2. Confirm key access to `deepseek-v4-flash` and check the account balance/pricing.
3. Obtain explicit approval for one non-sensitive prompt.
4. Record the returned model and usage/cost without logging the key or sensitive prompt data.

Do not activate billing, top up, or make a live request without explicit approval.
