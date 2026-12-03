import { ChatAnthropic } from "@langchain/anthropic";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { ChatOllama, OllamaEmbeddings } from "@langchain/ollama";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { ChatOpenRouter } from "@langchain/openrouter";
import { AI_CONFIG, type Effort } from "./config";

/**
 * The only file that knows about LLM providers. The agent, the scope guard and document search all get
 * their models from here, so adding a provider means a new case below and an entry in config.ts.
 */

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const ollamaBaseUrl = () => process.env.OLLAMA_BASE_URL || "http://localhost:11434";

export type ModelOptions = {
  maxTokens: number;
  /** Reasoning effort. Omit for the config default. */
  effort?: Effort;
  /** Another model of the same provider, e.g. a cheaper one for a classifier. */
  model?: string;
};

export function createChatModel({ maxTokens, effort, model = AI_CONFIG.model }: ModelOptions): BaseChatModel {
  const chosenEffort = effort ?? (AI_CONFIG.effort === "default" ? undefined : AI_CONFIG.effort);

  switch (AI_CONFIG.provider) {
    case "openrouter":
      return new ChatOpenRouter({
        model,
        apiKey: process.env.OPENROUTER_API_KEY,
        maxTokens,
        // OpenRouter's unified reasoning setting; models without reasoning ignore it.
        modelKwargs: { reasoning: { effort: chosenEffort ?? "low" } },
        // If the main model fails, OpenRouter tries these in order within the same request.
        ...(AI_CONFIG.fallbackModels.length ? { models: [model, ...AI_CONFIG.fallbackModels], route: "fallback" as const } : {}),
        siteUrl: AI_CONFIG.siteUrl,
        siteName: AI_CONFIG.siteName,
      });
    case "openai":
      return new ChatOpenAI({
        model,
        apiKey: process.env.OPENAI_API_KEY,
        maxTokens,
        ...(chosenEffort ? { reasoning: { effort: chosenEffort } } : {}),
      });
    case "anthropic":
      return new ChatAnthropic({ model, apiKey: process.env.ANTHROPIC_API_KEY, maxTokens });
    case "ollama":
      return new ChatOllama({ model, baseUrl: ollamaBaseUrl(), numPredict: maxTokens });
  }
}

/** The embeddings client for document search (lib/rag). */
export function createEmbeddings(): EmbeddingsInterface {
  const { provider, model } = AI_CONFIG.embedding;
  switch (provider) {
    case "openrouter":
    case "openai":
      return new OpenAIEmbeddings({
        model,
        apiKey: provider === "openrouter" ? process.env.OPENROUTER_API_KEY : process.env.OPENAI_API_KEY,
        ...(provider === "openrouter" ? { configuration: { baseURL: OPENROUTER_BASE_URL } } : {}),
        encodingFormat: "float",
        // Keep the line breaks between a chunk's title, section and text.
        stripNewLines: false,
        timeout: 10_000,
        // One retry: a slow or dropped connection would otherwise push document search down to keyword matching.
        maxRetries: 1,
      });
    case "ollama":
      return new OllamaEmbeddings({ model, baseUrl: ollamaBaseUrl() });
  }
}
