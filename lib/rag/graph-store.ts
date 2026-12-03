/**
 * The documents in Memgraph: (:Document)-[:HAS_SECTION]->(:DocSection {embedding}), with a vector index on
 * the embeddings. Loaded by `npm run graph:docs` (scripts/sync-docs.ts).
 *
 * Every section carries a fingerprint of the documents and embedding model it was built from. Search only
 * accepts sections with the current fingerprint, so an edited document that hasn't been synced again is
 * never answered from the old copy.
 */
import { createHash } from "node:crypto";
import { AI_CONFIG } from "@/lib/agent/config";
import { int, runRead } from "@/lib/graph/client";
import type { Chunk } from "./documents";

export const VECTOR_INDEX = "doc_section_embedding";

/** What gets embedded for a section. */
export const asText = (c: Chunk) => `${c.title}\n${c.section}\n${c.text}`;

export const fingerprint = (chunks: Chunk[]) =>
  createHash("sha256")
    .update(JSON.stringify([AI_CONFIG.embedding.provider, AI_CONFIG.embedding.model, chunks.map((c) => [c.source, asText(c)])]))
    .digest("hex")
    .slice(0, 16);

const SEARCH = `
  CALL vector_search.search($index, $limit, $vector) YIELD node, similarity
  WITH node, similarity WHERE node.fingerprint = $fingerprint
  RETURN node.source AS source, node.title AS title, node.section AS section, node.text AS text
  ORDER BY similarity DESC`;

/**
 * The closest sections according to Memgraph, or null if its copy is missing or out of date.
 * Throws if Memgraph can't be reached.
 */
export async function searchGraph(vector: number[], chunks: Chunk[], limit: number): Promise<Chunk[] | null> {
  const rows = await runRead<Chunk>(SEARCH, {
    index: VECTOR_INDEX,
    limit: int(limit),
    vector,
    fingerprint: fingerprint(chunks),
  });
  return rows.length === Math.min(limit, chunks.length) ? rows : null;
}
