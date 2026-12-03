const DEFAULT_BASE_URL = "https://api.gonkarouter.io";
const DEFAULT_MODEL = "deepseek-ai/DeepSeek-V4-Flash-0731";

export async function runAgent({ prompt, messages: priorMessages, onText = () => {}, fetchImpl = fetch, maxTurns = 20 }) {
  const apiKey = process.env.GONKA_API_KEY;
  if (!apiKey) throw new Error("GONKA_API_KEY is not set. Add it to your environment; never put it in source files.");
  const { toolDefinitions, executeTool } = await import("./tools.mjs");
  const baseURL = (process.env.ANTHROPIC_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, "");
  const model = process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
  const messages = priorMessages ? structuredClone(priorMessages) : [];
  if (prompt?.trim()) messages.push({ role: "user", content: prompt });
  if (messages.length === 0) throw new Error("A prompt or prior conversation is required.");
  const transcript = [];

  for (let turn = 0; turn < maxTurns; turn++) {
    const response = await fetchImpl(`${baseURL}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model,
        max_tokens: Number(process.env.AGENT_MAX_TOKENS || 4096),
        system: "You are a careful software engineering agent. Inspect before editing. Explain intended changes briefly. Prefer minimal, testable changes. Never claim a test passed unless you ran it. Use workspace-relative paths. Ask before destructive actions. The runtime independently enforces tool permissions.",
        messages,
        tools: toolDefinitions
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload?.error?.message || `Gonka API request failed with HTTP ${response.status}`;
      throw new Error(message);
    }
    if (!Array.isArray(payload.content)) throw new Error("Gonka returned an unexpected Messages API response.");

    messages.push({ role: "assistant", content: payload.content });
    const toolResults = [];
    for (const block of payload.content) {
      if (block.type === "text") {
        onText(block.text);
        transcript.push(block.text);
      } else if (block.type === "tool_use") {
        let result;
        try { result = await executeTool(block.name, block.input ?? {}); }
        catch (error) { result = { error: error.message }; }
        toolResults.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(result) });
      }
    }
    if (toolResults.length === 0) {\n      if (payload.stop_reason === "max_tokens") throw new Error("The model response reached the token limit before finishing. Reduce the task size and try again.");\n      return { text: transcript.join("\\n"), turns: turn + 1, stopReason: payload.stop_reason, messages };\n    }
    messages.push({ role: "user", content: toolResults });
  }
  throw new Error(`Agent reached the safety limit of ${maxTurns} model turns.`);
}
