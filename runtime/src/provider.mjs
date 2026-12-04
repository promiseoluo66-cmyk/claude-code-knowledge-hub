const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function retryDelay(response, attempt, baseDelayMs) {
  const header = response?.headers?.get("retry-after");
  if (header) {
    const seconds = Number(header);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
    if (Number.isFinite(delay) && delay >= 0) return Math.min(delay, 5000);
  }
  return Math.min(baseDelayMs * 2 ** attempt, 4000);
}

export async function requestWithRetry({
  fetchImpl = fetch, url, options, maxRetries = 2, timeoutMs = 60000,
  baseDelayMs = 400, sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
}) {
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) {
    throw new Error("Provider retry count must be between 0 and 5.");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1) throw new Error("Provider timeout must be positive.");
  const callerSignal = options?.signal;
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) throw callerSignal.reason || new DOMException("The operation was aborted.", "AbortError");
    let response;
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;
    try {
      response = await fetchImpl(url, { ...options, signal });
    } catch (error) {
      if (callerSignal?.aborted) throw callerSignal.reason || error;
      lastError = error;
      if (attempt === maxRetries) {
        throw new Error("Provider request failed after " + (attempt + 1) + " attempt(s): " + (error?.name === "TimeoutError" || error?.name === "AbortError" ? "request timed out" : error.message));
      }
      await sleep(Math.min(baseDelayMs * 2 ** attempt, 4000));
      continue;
    }
    if (!RETRYABLE_STATUS.has(response.status) || attempt === maxRetries) return response;
    await response.body?.cancel().catch(() => {});
    await sleep(retryDelay(response, attempt, baseDelayMs));
  }
  throw new Error("Provider request failed: " + (lastError?.message || "retry limit reached"));
}
