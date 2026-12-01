const config = require("./config");

const LLM_TIMEOUT_MS = 30_000;

function buildFallbackReply(messages) {
  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const query = String(lastUserMessage).toLowerCase();

  if (/(counsel|callback|call|connect|advisor|guidance)/i.test(query)) {
    return [
      "I can help connect you with a counselor for personalized admissions guidance.",
      '[[LEAD_FORM]]{"title":"Request Free Counselor Call"}[[/LEAD_FORM]]',
      '[[SUGGESTIONS]]["Check EAMCET Cutoffs","Talk to Counselor"][[/SUGGESTIONS]]',
    ].join("\n");
  }

  return "I can help you explore colleges, courses, entrance exams, and admissions. What would you like to know?";
}

/**
 * Calls an OpenAI-compatible /chat/completions endpoint.
 * Groq and OpenRouter both implement this shape, so switching providers
 * is just a base URL + API key swap (see config.js).
 *
 * @param {Array<{role: string, content: string}>} messages
 * @returns {Promise<string>} the assistant's reply text
 */
async function chatComplete(messages) {
  if (!config.llm.apiKey) {
    return buildFallbackReply(messages);
  }

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${config.llm.apiKey}`,
  };

  // OpenRouter asks for these optional attribution headers; harmless on Groq.
  if (config.llm.provider === "openrouter") {
    headers["HTTP-Referer"] = config.allowedOrigins[0] || "https://www.vidyavision.com";
    headers["X-Title"] = "VidyaVision Chatbot";
  }

  const body = {
    model: config.llm.model,
    messages,
    temperature: 0.4,
    // Kept low on purpose: replies should be short chat-widget answers, not
    // long-form write-ups. This also stretches Groq's free daily token quota.
    // Raised from 250 to 600 because the reasoning models spend part of this
    // budget on hidden reasoning before emitting any visible content.
    max_tokens: 600,
  };

  // Groq's gpt-oss models bill hidden reasoning tokens against max_tokens, so
  // at low budgets they finish with reason "length" and an EMPTY content field
  // (the widget then shows nothing). "low" keeps reasoning to a few tokens.
  // Gated on the model name so non-reasoning providers never see the field.
  if (/gpt-oss/.test(config.llm.model)) body.reasoning_effort = "low";

  const response = await fetchWithRetry(`${config.llm.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(
      `LLM request failed (${config.llm.provider}, ${response.status}): ${errorBody.slice(0, 500)}`
    );
  }

  const data = await response.json();
  const reply = data?.choices?.[0]?.message?.content;

  if (typeof reply !== "string") {
    throw new Error("LLM response did not contain a message.");
  }

  return reply;
}

// Groq's free tier caps tokens-per-minute (8000). When several questions are
// asked in quick succession the API answers 429 and the widget would drop to
// the "Paused" fallback. Retry once or twice after the delay Groq suggests.
async function fetchWithRetry(url, options, maxRetries = 2) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, options);
    if (response.status !== 429 || attempt >= maxRetries) return response;

    const body = await response.text().catch(() => "");
    const suggested = /try again in ([\d.]+)s/i.exec(body);
    const waitMs = Math.min(suggested ? parseFloat(suggested[1]) * 1000 + 500 : 3000, 15000);
    await new Promise((resolve) => setTimeout(resolve, waitMs));

    options = { ...options, signal: AbortSignal.timeout(LLM_TIMEOUT_MS) };
  }
}

module.exports = { chatComplete };
