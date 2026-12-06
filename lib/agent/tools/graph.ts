/** list_documents: the documents the agent can search, and the sections each one has. */
// <feature:memgraph>
/**
 * Graph tools: questions answered by Memgraph (see docs/memgraph.md). The template's example lists what the
 * document graph holds; replace or add queries over your own data the same way.
 *
 * Rules for graph tools:
 * - Every query is fixed and read-only (runRead). The model only supplies parameter values, never Cypher.
 * - When Memgraph is off, return a result that tells the model what to do instead, or fall back as below.
 */
// </feature:memgraph>
import { tool } from "langchain";
import { z } from "zod";
// <feature:memgraph>
import { GraphUnavailableError, runRead } from "@/lib/graph/client";
import { fingerprint } from "@/lib/rag/graph-store";
// </feature:memgraph>
import { loadChunks, type Chunk } from "@/lib/rag/documents";
import { LOOKUP, result, safely, status, type Runtime } from "./shared";

// <feature:memgraph>
// Only sections synced from the current files count (the same fingerprint rule as search), so an out-of-date
// copy, or another project's documents in a shared Memgraph, is never listed.
const DOCUMENT_OUTLINE = `
  MATCH (d:Document)-[:HAS_SECTION]->(s:DocSection)
  WHERE s.fingerprint = $fingerprint
  WITH d, s ORDER BY s.position
  WITH d, [x IN collect(DISTINCT s.section) WHERE x <> ""] AS sections
  RETURN d.id AS source, d.title AS title, sections
  ORDER BY title`;
// </feature:memgraph>

type OutlineRow = { source: string; title: string; sections: string[] };

/** The same outline straight from the files, for when Memgraph is off or out of date. */
function outlineFromFiles(chunks: Chunk[]): OutlineRow[] {
  const docs = new Map<string, OutlineRow>();
  for (const c of chunks) {
    const doc = docs.get(c.source) ?? { source: c.source, title: c.title, sections: [] };
    if (c.section && !doc.sections.includes(c.section)) doc.sections.push(c.section);
    docs.set(c.source, doc);
  }
  return [...docs.values()];
}

export const listDocuments = tool(
  ({ titleContains }, runtime: Runtime) =>
    safely(async () => {
      status(runtime, "Looking at the documents…");
      const chunks = await loadChunks();
      let rows = outlineFromFiles(chunks);
      // <feature:memgraph>
      try {
        const synced = await runRead<OutlineRow>(DOCUMENT_OUTLINE, { fingerprint: fingerprint(chunks) });
        if (synced.length) rows = synced; // otherwise not loaded or out of date (npm run graph:docs)
      } catch (err) {
        if (!(err instanceof GraphUnavailableError)) throw err;
      }
      // </feature:memgraph>
      const filter = titleContains?.toLowerCase();
      return result({ documents: filter ? rows.filter((r) => r.title.toLowerCase().includes(filter)) : rows });
    }),
  {
    name: "list_documents",
    description:
      "List the documents you can search and the sections each one has. Use it when the user asks what you know about, " +
      "or to find where a topic is covered before searching.",
    schema: z.object({ titleContains: z.string().optional().describe("Only documents whose title contains this") }),
    metadata: LOOKUP,
  },
);

export const graphTools = [listDocuments];
