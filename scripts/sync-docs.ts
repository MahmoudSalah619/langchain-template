/**
 * Replace the documents in Memgraph with knowledge/*.md and their embeddings.
 * Needs MEMGRAPH_URL and the embedding provider's key. Run it after editing a document or changing the
 * embedding model. (An empty Memgraph is filled automatically on first use.)
 *
 *   npm run graph:docs
 */
import { graphDriver } from "../lib/graph/client";
import { loadDocuments } from "../lib/rag/graph-store";

async function main() {
  const { documents, sections, dimensions } = await loadDocuments();
  console.log(`Loaded ${documents} documents, ${sections} sections, ${dimensions}-dimension vectors`);
  console.log("See them in Lab (http://localhost:3010): MATCH p=(:Document)-[:HAS_SECTION]->() RETURN p;");
  await graphDriver().close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
