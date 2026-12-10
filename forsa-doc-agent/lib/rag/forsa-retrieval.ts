/**
 * Hybrid retrieval for search_docs:
 *
 * 1. Keyword graph (lib/graph/forsa.ts): the customer's own words and the model's query are matched against the
 *    Keyword nodes docs/chat/src.py loaded. The intents and records they hit are turned into passages: an intent
 *    becomes its approved Q&A section from knowledge/ (the docx text, which is newer than the workbook's answers),
 *    a kiosk becomes its own record straight from the graph.
 * 2. Embedding search (search.ts): Memgraph's vector index, or in memory when it's down.
 *
 * The two rankings are merged with reciprocal rank fusion (see retrieve()).
 *
 * The keyword graph is precise for Egyptian Arabic and the exact phrases customers use; embeddings cover
 * everything the keyword list doesn't. Either one alone still works if the other is unavailable.
 */
import { AI_CONFIG } from "@/lib/agent/config";
import { GraphUnavailableError } from "@/lib/graph/client";
import { matchMessage, type GraphMatch } from "@/lib/graph/forsa";
import { loadChunks, type Chunk } from "./documents";
import { searchDocs } from "./search";

export type Passage = Chunk & {
  /** Why it was returned: matched keywords from the graph, a linked awareness tip, or embedding similarity. */
  via: string;
};

export type Retrieval = {
  method: { graph: "matched" | "no match" | "unavailable"; embeddings: string };
  passages: Passage[];
};

/** Rank fusion constants: a small K makes the top ranks count; the graph weighs a bit less than embeddings. */
const RRF_K = 10;
const GRAPH_WEIGHT = 0.8;
/** Passages allowed beyond topK, so graph-only hits aren't cut. */
const EXTRA_FROM_GRAPH = 3;

let chunkCache: Promise<Chunk[]> | null = null;
const chunks = () => (chunkCache ??= loadChunks().catch((err) => ((chunkCache = null), Promise.reject(err))));

const startsWith = (prefix: string) => (c: Chunk) => c.section.startsWith(`${prefix} |`) || c.section === prefix;

/** The knowledge/ section for an intent or record from the graph. Locations come from the graph itself. */
function passageFor(label: string, node: Record<string, unknown>, all: Chunk[]): Chunk | undefined {
  switch (label) {
    case "Intent":
      return all.find((c) => c.text.includes(`Question (${node.intent_id})`));
    case "Terminology":
      return all.find((c) => c.source === "generated-terminology.md" && startsWith(String(node.term_en))(c));
    case "MerchantSector":
      return all.find((c) => c.source === "generated-merchant-sectors.md" && startsWith(String(node.name_en))(c));
    case "AwarenessTopic":
      return all.find((c) => c.source === "generated-customer-awareness.md" && c.section === node.topic);
    case "ContactInfo":
      return all.find((c) => c.source === "generated-contacts.md");
    case "Location": {
      const n = node as Record<string, string | number | null>;
      return {
        source: "memgraph:Location",
        title: "Forsa branches and activation points | فروع ونقاط تفعيل فرصة",
        section: `${n.title_en} | ${n.title_ar}`,
        text: [
          `Type: ${n.location_type}. City: ${n.city_en} | ${n.city_ar}${n.area_ar ? `, ${n.area_ar}` : ""}`,
          `Address: ${n.address_en} | العنوان: ${n.address_ar}`,
          `Hours: ${n.hours_en} | المواعيد: ${n.hours_ar}`,
          n.google_maps_url ? `[Google Maps](${n.google_maps_url})` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    }
  }
}

function graphPassages(match: GraphMatch, all: Chunk[]): Passage[] {
  const out: Passage[] = [];
  const add = (chunk: Chunk | undefined, via: string) => {
    if (chunk && !out.some((p) => p.source === chunk.source && p.section === chunk.section && p.text === chunk.text)) {
      out.push({ ...chunk, via });
    }
  };
  for (const i of match.intents) add(passageFor("Intent", { intent_id: i.id }, all), `keywords: ${i.keywords.join(", ")}`);
  for (const r of match.records) add(passageFor(r.label, r.node, all), `keywords: ${r.keywords.join(", ")}`);
  for (const a of match.awareness) {
    add(passageFor("AwarenessTopic", { topic: a.topic }, all), `awareness tip linked to ${a.intent}: mention it only if it fits the question`);
  }
  return out;
}

/**
 * Passages for a question. `customerMessage` is the customer's latest message as they wrote it: the keyword
 * index holds their phrasing (Egyptian Arabic, typos), which the model's rewritten query may have lost.
 */
export async function retrieve(query: string, customerMessage = "", limit: number = AI_CONFIG.rag.topK): Promise<Retrieval> {
  const all = await chunks();

  let graph: Retrieval["method"]["graph"] = "no match";
  let fromGraph: Passage[] = [];
  try {
    const match = await matchMessage(`${customerMessage}\n${query}`);
    fromGraph = graphPassages(match, all);
    if (fromGraph.length) graph = "matched";
  } catch (err) {
    graph = "unavailable";
    if (!(err instanceof GraphUnavailableError)) console.warn("[rag] keyword graph lookup failed:", err);
  }

  // Reciprocal rank fusion: each list adds weight / (K + rank). A passage both lists found rises to the top; on a
  // disagreement, the embedding pick goes first (a single shared keyword like "القسط الشهري" can point at the
  // wrong question). Graph-only hits (a kiosk, a sector) are kept, since they're what embeddings miss.
  const { method, chunks: similar } = await searchDocs(query, limit);
  const fused = new Map<string, { passage: Passage; score: number }>();
  const add = (list: Passage[], weight: number) =>
    list.forEach((p, rank) => {
      const key = `${p.source}#${p.section}#${p.text.slice(0, 80)}`;
      const entry = fused.get(key) ?? { passage: p, score: 0 };
      if (entry.passage.via === "similar meaning" && p.via !== "similar meaning") entry.passage = p; // keep the graph's reason
      entry.score += weight / (RRF_K + rank + 1);
      fused.set(key, entry);
    });
  add(similar.filter((c) => c.section).map((c) => ({ ...c, via: "similar meaning" })), 1);
  add(fromGraph, GRAPH_WEIGHT);
  const passages = [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit + EXTRA_FROM_GRAPH)
    .map((e) => e.passage);
  return { method: { graph, embeddings: method }, passages };
}
