require("dotenv").config();

const PROVIDER_BASE_URLS = {
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

// Groq decommissioned the llama-3.1 models; openai/gpt-oss-20b is the current
// fast, low-cost default on Groq and has the most generous free-tier quota.
// The exact model ID string differs per provider, so this is a map, not one constant.
const DEFAULT_MODELS = {
  groq: "openai/gpt-oss-20b",
  openrouter: "meta-llama/llama-3.1-8b-instruct",
};

const provider = (process.env.LLM_PROVIDER || "groq").toLowerCase();

if (!PROVIDER_BASE_URLS[provider]) {
  throw new Error(
    `Unknown LLM_PROVIDER "${provider}". Use "groq" or "openrouter".`
  );
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  allowedOrigins: (process.env.ALLOWED_ORIGINS || "*")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  adminToken: process.env.ADMIN_TOKEN || "",
  llm: {
    provider,
    apiKey: process.env.LLM_API_KEY || "",
    model: process.env.LLM_MODEL || DEFAULT_MODELS[provider],
    baseUrl: PROVIDER_BASE_URLS[provider],
  },
};
