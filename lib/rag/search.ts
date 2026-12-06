/**
 * Retrieval over the documents, by embedding similarity. Sources, in order:
 *
 * 1. Memgraph's vector index (graph-store.ts), if `npm run graph:docs` loaded the current documents.
 * 2. Vectors built in memory on first use, when Memgraph is off, empty or out of date.
 * 3. Shared words, when embeddings can't be used (no API key, request failed).
 */
import { AI_CONFIG, isEmbeddingConfigured } from "@/lib/agent/config";
import { asText, loadChunks, type Chunk } from "./documents";
import { embed } from "./embeddings";
// <feature:memgraph>
import { searchGraph } from "./graph-store";
// </feature:memgraph>

export type SearchResult = { method: "memgraph" | "embeddings" | "keywords"; chunks: Chunk[] };

let chunkCache: Promise<Chunk[]> | null = null;
let vectorCache: Promise<number[][]> | null = null;

// A failed load isn't cached, so the next question tries again.
function getChunks() {
  chunkCache ??= loadChunks().catch((err) => {
    chunkCache = null;
    throw err;
  });
  return chunkCache;
}
function getVectors(chunks: Chunk[]) {
  vectorCache ??= embed(chunks.map(asText)).catch((err) => {
    vectorCache = null;
    throw err;
  });
  return vectorCache;
}

export function cosine(a: number[], b: number[]) {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return dot / (Math.sqrt(aa * bb) || 1);
}

const STOP_WORDS = new Set("a an and are at be can do does for from how i if in is it my of on or the this to what when where with you your".split(" "));

/** Lowercase words without stop words, with a trailing "s" dropped so "returns" matches "return". */
const words = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((w) => !STOP_WORDS.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/** Score = the query words a chunk contains, rarer words counting more. Chunks with none are left out. */
export function keywordRank(query: string, chunks: Chunk[]) {
  const sets = chunks.map((c) => new Set(words(asText(c))));
  const terms = [...new Set(words(query))];
  const weight = new Map(terms.map((t) => [t, Math.log(1 + chunks.length / (1 + sets.filter((s) => s.has(t)).length))]));
  return chunks
    .map((chunk, i) => ({ chunk, score: terms.reduce((sum, t) => sum + (sets[i].has(t) ? weight.get(t)! : 0), 0) }))
    .filter((r) => r.score > 0);
}

/** The `limit` most relevant chunks for a question. */
export async function searchDocs(query: string, limit: number = AI_CONFIG.rag.topK): Promise<SearchResult> {
  const chunks = await getChunks();
  const top = (ranked: { chunk: Chunk; score: number }[]) =>
    ranked.sort((a, b) => b.score - a.score).slice(0, limit).map((r) => r.chunk);

  if (isEmbeddingConfigured()) {
    try {
      const [q] = await embed([query]);
      // <feature:memgraph>
      try {
        const found = await searchGraph(q, chunks, limit);
        if (found) return { method: "memgraph", chunks: found };
        console.warn("[rag] Memgraph's documents are missing or out of date (npm run graph:docs); searching in memory");
      } catch (err) {
        console.warn("[rag] Memgraph unavailable, searching in memory:", err instanceof Error ? err.message : err);
      }
      // </feature:memgraph>
      const vectors = await getVectors(chunks);
      return { method: "embeddings", chunks: top(chunks.map((chunk, i) => ({ chunk, score: cosine(q, vectors[i]) }))) };
    } catch (err) {
      console.warn("[rag] embeddings unavailable, using keyword search:", err);
    }
  }
  return { method: "keywords", chunks: top(keywordRank(query, chunks)) };
}
