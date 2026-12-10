/** Turns texts into vectors with the configured embedding provider (AI_CONFIG.embedding, created in lib/agent/model.ts). */
import type { EmbeddingsInterface } from "@langchain/core/embeddings";
import { createEmbeddings } from "@/lib/agent/model";

// Created on first use: some clients throw without an API key.
let client: EmbeddingsInterface | null = null;

export function embed(texts: string[]): Promise<number[][]> {
  client ??= createEmbeddings();
  return client.embedDocuments(texts);
}
