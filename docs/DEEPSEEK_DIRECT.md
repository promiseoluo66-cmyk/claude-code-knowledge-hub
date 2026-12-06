# Direct DeepSeek provider for worker runtime

The worker broker supports two parent-configured providers:

- `gonka` (default): existing GonkaRouter Anthropic Messages API integration.
- `deepseek`: direct DeepSeek API using its OpenAI-compatible Chat Completions format.

## Configuration

Set these values in the trusted parent environment or a secret manager. Do not put the real key in tracked files, child-worker environments, prompts, or logs.

```env
WORKER_PROVIDER=deepseek
DEEPSEEK_API_KEY= # add privately in your environment/secret settings
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
```

The parent broker reads the key and fixes the endpoint/model. Child workers cannot select a provider, URL, model, or authorization header. Provider responses are normalized into the existing internal text envelope, so the worker loop and workspace permissions are unchanged.

The adapter sends bounded, non-streaming requests to `/chat/completions`, uses bearer authentication, enforces existing role token caps and per-worker call limits, and validates the returned text before passing it to a child.

Official API references:
- https://api-docs.deepseek.com/
- https://api-docs.deepseek.com/api/create-chat-completion/

## Cost and live verification

Mocked tests verify request construction, response normalization, malformed responses, and credential isolation. They do not verify account access or free quota.

DeepSeek API usage is priced by token usage according to its current pricing page. Before a live request, check your account's available balance/free allowance and current pricing. No live DeepSeek or Gonka request is made by the mocked tests.
