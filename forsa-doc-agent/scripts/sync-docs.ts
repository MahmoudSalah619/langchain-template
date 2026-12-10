/**
 * Load the documents (knowledge/*.md) and their embeddings into Memgraph, replacing the old copy.
 * Needs the embedding provider's key. Run it again after editing a document or changing the embedding model.
 *
 *   npm run graph:docs
 */
import neo4j from "neo4j-driver";
import { AI_CONFIG, isEmbeddingConfigured } from "../lib/agent/config";
import { loadChunks } from "../lib/rag/documents";
import { embed } from "../lib/rag/embeddings";
import { asText } from "../lib/rag/documents";
import { VECTOR_INDEX, fingerprint } from "../lib/rag/graph-store";

const driver = neo4j.driver(
  process.env.MEMGRAPH_URI || "bolt://localhost:7687",
  neo4j.auth.basic(process.env.MEMGRAPH_USER ?? "", process.env.MEMGRAPH_PASSWORD ?? ""),
  { disableLosslessIntegers: true },
);

async function main() {
  if (!isEmbeddingConfigured()) {
    throw new Error(`No API key for the embedding provider (EMBEDDING_PROVIDER=${AI_CONFIG.embedding.provider}). Put it in .env.local.`);
  }

  // Embed first: if this fails, the graph is left as it was.
  const chunks = await loadChunks();
  if (!chunks.length) throw new Error(`No documents in ${AI_CONFIG.rag.knowledgeDir}/`);
  const vectors = await embed(chunks.map(asText));
  const print = fingerprint(chunks);
  const rows = chunks.map((c, i) => ({
    ...c,
    // The position keeps ids unique when a long section became several chunks.
    id: `${c.source}#${c.section}#${i}`,
    position: neo4j.int(i),
    embedding: vectors[i],
  }));

  const session = driver.session();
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
        { rows, print, model: AI_CONFIG.embedding.model },
      );
    });
    // Collect the deleted sections now: otherwise the new index can pick up their not-yet-collected versions, and
    // searches right after a sync fail with "Trying to get a property from a deleted object".
    await session.run("FREE MEMORY");
    await session.run(
      `CREATE VECTOR INDEX ${VECTOR_INDEX} ON :DocSection(embedding) ` +
        `WITH CONFIG {"dimension": ${vectors[0].length}, "capacity": ${Math.max(1000, chunks.length * 2)}, "metric": "cos"}`,
    );

    const documents = new Set(chunks.map((c) => c.source)).size;
    console.log(`Loaded ${documents} documents, ${chunks.length} sections, ${vectors[0].length}-dimension vectors`);
    console.log("See them in Lab (http://localhost:3010): MATCH p=(:Document)-[:HAS_SECTION]->() RETURN p;");
  } finally {
    await session.close();
    await driver.close();
  }
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await driver.close();
  process.exit(1);
});
