"use strict";

// Multi-provider OpenAI-compatible text + tool-calling fallback agent
// Supports OpenRouter (:free models!), OpenAI, DeepSeek Flash, Groq, or any custom endpoint.

const PROVIDER_PRESETS = {
  openrouter: {
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
  },
  openai: {
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
  },
  deepseek: {
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
  },
};

function toOpenAiTools(geminiDeclarations = []) {
  return geminiDeclarations.map((fn) => {
    const convertSchema = (node) => {
      if (!node || typeof node !== "object") return node;
      const copy = { ...node };
      if (typeof copy.type === "string") copy.type = copy.type.toLowerCase();
      if (copy.properties && typeof copy.properties === "object") {
        copy.properties = Object.fromEntries(
          Object.entries(copy.properties).map(([k, v]) => [k, convertSchema(v)])
        );
      }
      return copy;
    };
    return {
      type: "function",
      function: {
        name: fn.name,
        description: fn.description || "",
        parameters: convertSchema(fn.parameters || { type: "OBJECT", properties: {} }),
      },
    };
  });
}

async function runFallbackChatTurn({
  provider = "openrouter",
  apiKey,
  baseUrl,
  model,
  systemInstruction,
  userText,
  geminiDeclarations = [],
  onToolCall = null,
  fetchImpl = fetch,
  maxSteps = 4,
}) {
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.openrouter;
  const resolvedUrl = (baseUrl || preset.baseUrl).replace(/\/+$/, "");
  const resolvedModel = model || preset.defaultModel;
  const tools = toOpenAiTools(geminiDeclarations);

  const messages = [
    ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
    { role: "user", content: String(userText || "") },
  ];

  for (let step = 0; step < maxSteps; step++) {
    const resp = await fetchImpl(`${resolvedUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: resolvedModel,
        messages,
        tools,
        tool_choice: "auto",
        temperature: 0.3,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`${provider} HTTP ${resp.status}: ${errText.slice(0, 200)}`);
    }

    const data = await resp.json();
    const msg = data.choices?.[0]?.message || {};
    const toolCalls = msg.tool_calls || [];

    if (!toolCalls.length) {
      return { ok: true, text: (msg.content || "Ho gaya sir.").trim(), provider, model: resolvedModel };
    }

    messages.push({ role: "assistant", content: msg.content || null, tool_calls: toolCalls });
    for (const tc of toolCalls) {
      const fnName = tc.function?.name || "";
      let args = {};
      try {
        args = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        args = {};
      }
      const result = onToolCall ? await onToolCall(fnName, args) : { ok: false, error: "No tool handler" };
      messages.push({
        role: "tool",
        tool_call_id: tc.id || "call_0",
        content: JSON.stringify(result),
      });
    }
  }

  return { ok: true, text: "Ho gaya sir — steps complete kar diye.", provider, model: resolvedModel };
}

module.exports = { PROVIDER_PRESETS, toOpenAiTools, runFallbackChatTurn };
