/**
 * The documents in Memgraph: (:Document)-[:HAS_SECTION]->(:DocSection {embedding}), with a vector index on
 * the embeddings.
 *
 * Memgraph is the source of truth while MEMGRAPH_URL is set. An empty database is filled from knowledge/ on
 * first use; one that already has documents is used as it is, and only `npm run graph:docs` replaces them.
 */
import { createHash } from "node:crypto";
import neo4j from "neo4j-driver";
import { AI_CONFIG, isEmbeddingConfigured } from "@/lib/agent/config";
import { graphDriver, int, runRead } from "@/lib/graph/client";
import { asText, loadChunks, type Chunk } from "./documents";
import { embed } from "./embeddings";

export const VECTOR_INDEX = "doc_section_embedding";

/** Tells whether the graph's copy still matches the files. */
const fingerprint = (chunks: Chunk[]) =>
  createHash("sha256")
    .update(JSON.stringify(chunks.map((c) => [c.source, asText(c)])))
    .digest("hex")
    .slice(0, 16);

function requireEmbeddings() {
  if (!isEmbeddingConfigured()) {
    throw new Error(`No API key for the embedding provider (EMBEDDING_PROVIDER=${AI_CONFIG.embedding.provider}). Put it in .env.local.`);
  }
}

/** Replaces the documents in Memgraph with knowledge/*.md and their embeddings. */
export async function loadDocuments() {
  requireEmbeddings();
  // Embed first: if this fails, the graph is left as it was.
  const chunks = await loadChunks();
  if (!chunks.length) throw new Error(`No documents in ${AI_CONFIG.rag.knowledgeDir}/`);
  const vectors = await embed(chunks.map(asText));
  const rows = chunks.map((c, i) => ({
    ...c,
    // The position keeps ids unique when a long section became several chunks.
    id: `${c.source}#${c.section}#${i}`,
    position: neo4j.int(i),
    embedding: vectors[i],
  }));

  const session = graphDriver().session();
  try {
    // Schema queries must be auto-commit in Memgraph. The index is rebuilt because its size follows the model.
    const indexes = await session.run("SHOW VECTOR INDEX INFO");
    if (indexes.records.some((r) => r.get("index_name") === VECTOR_INDEX)) {
      await session.run(`DROP VECTOR INDEX ${VECTOR_INDEX}`);
    }
    // Only document nodes are replaced; any other graph data is untouched. One transaction, so it's all or nothing.
    await session.executeWrite(async (tx) => {
      await tx.run("MATCH (n) WHERE n:Document OR n:DocSection DETACH DELETE n");
      await tx.run(
        `UNWIND $rows AS row
         MERGE (d:Document {id: row.source})
         SET d.title = row.title
         CREATE (d)-[:HAS_SECTION]->(:DocSection {
           id: row.id, source: row.source, title: row.title, section: row.section, text: row.text,
           position: row.position, fingerprint: $print, model: $model, embedding: row.embedding
         })`,
        { rows, print: fingerprint(chunks), model: AI_CONFIG.embedding.model },
      );
    });
    await session.run(
      `CREATE VECTOR INDEX ${VECTOR_INDEX} ON :DocSection(embedding) ` +
        `WITH CONFIG {"dimension": ${vectors[0].length}, "capacity": ${Math.max(1000, chunks.length * 2)}, "metric": "cos"}`,
    );
  } finally {
    await session.close();
  }
  return { documents: new Set(chunks.map((c) => c.source)).size, sections: chunks.length, dimensions: vectors[0].length };
}

async function prepare() {
  const stored = await runRead<{ model: string; fingerprint: string }>(
    "MATCH (s:DocSection) RETURN s.model AS model, s.fingerprint AS fingerprint LIMIT 1",
  );
  if (!stored.length) {
    console.log("[rag] Memgraph has no documents yet; loading knowledge/ into it");
    await loadDocuments();
    return;
  }
  // Vectors from different models can't be compared.
  if (stored[0].model !== AI_CONFIG.embedding.model) {
    throw new Error(
      `Memgraph's documents were embedded with ${stored[0].model}, not ${AI_CONFIG.embedding.model}. Run npm run graph:docs.`,
    );
  }
  // A deployment may have no files at all: the graph is enough.
  const chunks = await loadChunks().catch(() => []);
  if (chunks.length && fingerprint(chunks) !== stored[0].fingerprint) {
    console.warn("[rag] knowledge/ differs from Memgraph's documents; answering from Memgraph (npm run graph:docs replaces them)");
  }
}

let ready: Promise<void> | null = null;

/** Checks the graph once per process, loading it if it's empty. A failure isn't cached. */
export function ensureDocuments() {
  ready ??= prepare().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

const SEARCH = `
  CALL vector_search.search($index, $limit, $vector) YIELD node, similarity
  RETURN node.source AS source, node.title AS title, node.section AS section, node.text AS text
  ORDER BY similarity DESC`;

/** The closest sections according to Memgraph. */
export async function searchGraph(query: string, limit: number): Promise<Chunk[]> {
  requireEmbeddings();
  await ensureDocuments();
  const [vector] = await embed([query]);
  return runRead<Chunk>(SEARCH, { index: VECTOR_INDEX, limit: int(limit), vector });
}
