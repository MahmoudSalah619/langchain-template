import { CHAT_LIMITS } from "./limits";

/**
 * Tunables for the agent: which model, what one turn may cost, and which guards run.
 * Everything that depends on the environment is read here, so the rest of the code never touches process.env
 * for settings (API keys are read where the client is created, in model.ts).
 */

export type Provider = "openrouter" | "openai" | "anthropic" | "ollama";
export type EmbeddingProvider = "openrouter" | "openai" | "ollama";
export type Effort = "low" | "medium" | "high";

const env = (name: string) => process.env[name]?.trim() || undefined;
const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T =>
  value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const PROVIDERS = ["openrouter", "openai", "anthropic", "ollama"] as const;
const EMBEDDING_PROVIDERS = ["openrouter", "openai", "ollama"] as const;

/** Used when CHAT_MODEL isn't set. Each must support tool calling. */
export const DEFAULT_CHAT_MODELS: Record<Provider, string> = {
  openrouter: "z-ai/glm-5.3-flash",
  openai: "gpt-5-mini",
  anthropic: "claude-sonnet-5-5",
  ollama: "qwen3",
};

/** Used when EMBEDDING_MODEL isn't set. */
export const DEFAULT_EMBEDDING_MODELS: Record<EmbeddingProvider, string> = {
  openrouter: "openai/text-embedding-3-small",
  openai: "text-embedding-3-small",
  ollama: "nomic-embed-text",
};

/** The environment variable holding each provider's key (Ollama runs locally and needs none). */
export const API_KEY_VARS: Record<Provider, string | null> = {
  openrouter: "OPENROUTER_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  ollama: null,
};

const provider = oneOf(env("CHAT_PROVIDER"), PROVIDERS, "openrouter");
// Anthropic has no embeddings API, so an Anthropic agent embeds through OpenRouter unless told otherwise.
const embeddingProvider = oneOf(env("EMBEDDING_PROVIDER"), EMBEDDING_PROVIDERS, provider === "anthropic" ? "openrouter" : provider);

export const AI_CONFIG = {
  provider,
  /** Override with CHAT_MODEL. It must support tool calling. */
  model: env("CHAT_MODEL") ?? DEFAULT_CHAT_MODELS[provider],
  /** OpenRouter only: models tried in order if the main one is down or refuses. Comma-separated in CHAT_FALLBACK_MODELS. */
  fallbackModels: (env("CHAT_FALLBACK_MODELS") ?? "").split(",").map((m) => m.trim()).filter(Boolean),
  /**
   * Reasoning effort, for models that support it (OpenRouter and OpenAI; ignored for Anthropic and Ollama).
   * OpenRouter defaults to "low", which keeps tool-driven chat quick; OpenAI sends nothing unless CHAT_EFFORT is set,
   * because its non-reasoning models reject the setting.
   */
  effort: oneOf<Effort | "default">(env("CHAT_EFFORT"), ["low", "medium", "high"], "default"),
  maxOutputTokens: 4096,

  embedding: {
    provider: embeddingProvider,
    model: env("EMBEDDING_MODEL") ?? DEFAULT_EMBEDDING_MODELS[embeddingProvider],
  },

  /** OpenRouter shows these on its dashboard as the app making the requests. */
  siteUrl: env("SITE_URL") ?? "http://localhost:3000",
  siteName: "forsa-doc-agent",

  /** Model calls allowed per user message (each tool round trip is one call). */
  maxModelCallsPerTurn: 8,
  /** Tool calls allowed per user message. */
  maxToolCallsPerTurn: 12,

  /** Request limits, checked in the API route before any model call. */
  maxMessageChars: CHAT_LIMITS.maxMessageChars,
  maxHistoryMessages: CHAT_LIMITS.maxMessages,
  rateLimit: { requests: 15, windowMs: 60_000 },

  guards: {
    /** A classifier call before the agent that refuses out-of-scope messages. CHAT_SCOPE_GUARD=off to rely on the prompt alone. */
    scope: env("CHAT_SCOPE_GUARD") !== "off",
    /** Checks final replies (false "done" claims and any checks you add) and asks again. CHAT_REPLY_GUARD=off to skip. */
    reply: env("CHAT_REPLY_GUARD") !== "off",
    /** Skips a lookup tool call the model already made, with the same arguments, in this turn. */
    loop: true,
    /** Removes emojis from streamed text (models copy them from the history even when told not to). */
    stripEmoji: true,
  },

  rag: {
    /** Folder of Markdown documents the agent searches, relative to the project root. */
    knowledgeDir: "knowledge",
    /** Sections returned per search. */
    topK: 5,
    /** A "##" section longer than this (in characters) is split further. 2000 keeps every Q&A answer (EN + AR) in one chunk. */
    chunkSize: 2000,
    chunkOverlap: 150,
  },
} as const;

/** True when the chat provider has what it needs to run. */
export function isAiConfigured() {
  const key = API_KEY_VARS[AI_CONFIG.provider];
  return key === null || Boolean(process.env[key]);
}

/** True when document search can embed text. Without it, search falls back to keyword matching. */
export function isEmbeddingConfigured() {
  const key = API_KEY_VARS[AI_CONFIG.embedding.provider];
  return key === null || Boolean(process.env[key]);
}

/** Why the agent can't run, for logs and scripts. */
export function missingConfigMessage() {
  const key = API_KEY_VARS[AI_CONFIG.provider];
  return `${key} is not set (CHAT_PROVIDER=${AI_CONFIG.provider}). Copy .env.example to .env.local and add your key.`;
}
