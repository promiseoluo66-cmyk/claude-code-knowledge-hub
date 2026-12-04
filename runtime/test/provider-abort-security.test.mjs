import test from "node:test";
import assert from "node:assert/strict";
import { requestWithRetry } from "../src/provider.mjs";

test("caller cancellation is forwarded to fetch and is never retried", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const fetchImpl = async (_url, options) => {
    attempts++;
    assert.equal(options.signal.aborted, true);
    throw options.signal.reason;
  };

  controller.abort(new Error("user cancelled"));
  await assert.rejects(
    () => requestWithRetry({
      fetchImpl,
      url: "https://provider.invalid/v1/messages",
      options: { method: "POST", signal: controller.signal },
      maxRetries: 3,
      timeoutMs: 1000,
      sleep: async () => {}
    }),
    /user cancelled/
  );
  assert.equal(attempts, 1);
});

test("caller cancellation during a request aborts the active fetch without another attempt", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const fetchImpl = async (_url, options) => {
    attempts++;
    return await new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      controller.abort(new Error("cancel during request"));
    });
  };

  await assert.rejects(
    () => requestWithRetry({
      fetchImpl,
      url: "https://provider.invalid/v1/messages",
      options: { method: "POST", signal: controller.signal },
      maxRetries: 2,
      timeoutMs: 1000,
      sleep: async () => {}
    }),
    /cancel during request/
  );
  assert.equal(attempts, 1);
});

test("request timeout remains retryable and ends with a timeout-specific error", async () => {
  let attempts = 0;
  const fetchImpl = async (_url, options) => {
    attempts++;
    return await new Promise((_, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
    });
  };

  await assert.rejects(
    () => requestWithRetry({
      fetchImpl,
      url: "https://provider.invalid/v1/messages",
      options: { method: "POST" },
      maxRetries: 1,
      timeoutMs: 5,
      baseDelayMs: 0,
      sleep: async () => {}
    }),
    /request timed out/
  );
  assert.equal(attempts, 2);
});
