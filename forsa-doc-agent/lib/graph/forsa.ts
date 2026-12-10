/**
 * Retrieval over Forsa's content graph, loaded into Memgraph by docs/chat/src.py (`npm run graph:load`):
 *
 *   (:Keyword {norm_key})-[:MATCHES]->(:Intent | :Terminology | :MerchantSector | :Location | :AwarenessTopic | :ContactInfo)
 *   (:Terminology | :Location | :ContactInfo)-[:MAPS_TO_INTENT]->(:Intent)
 *   (:MerchantSector)-[:SUPPORTS_INTENT]->(:Intent)
 *   (:AwarenessTopic)-[:TRIGGERS_ON_INTENT]->(:Intent)
 *   (:Intent)-[:BELONGS_TO_SECTION]->(:Section)
 *
 * The customer's message is cut into word n-grams, each normalized exactly like src.py's normalize_keyword(),
 * and looked up as Keyword nodes. The hits say which questions (intents) and which records (a kiosk, a sector,
 * a term) the message is about. search_docs puts those first, ahead of embedding search.
 */
import { int, runRead } from "./client";

// ---------------------------------------------------------------------------------------------------------
// normalize_keyword() from docs/chat/src.py. The two MUST stay identical: Keyword.norm_key was built with the
// Python one. tests/forsa-graph.test.ts checks this port against keys the Python function produced.

const AR_DIACRITICS = /[ؗ-ًؚ-ْـ]/g; // harakat + tatweel
const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
const ASCII_DIGITS = "01234567890123456789";
const TRAILING_PUNCT = /[\s?؟!.,،:;]+$/;

export function normalizeKeyword(text: string): string {
  let t = text.normalize("NFKC").toLowerCase();
  t = [...t].map((ch) => {
    const i = ARABIC_INDIC.indexOf(ch);
    return i === -1 ? ch : ASCII_DIGITS[i];
  }).join("");
  t = t.replace(AR_DIACRITICS, "");
  t = t.replace(/[إأآٱ]/g, "ا");
  t = t.replaceAll("ى", "ي").replaceAll("ة", "ه");
  t = t.replace(/\s+/g, " ").trim();
  return t.replace(TRAILING_PUNCT, "");
}

// ---------------------------------------------------------------------------------------------------------
// Candidate keys from a message

/** Longest keyword in the index, in words. Longer n-grams can't match anything. */
const MAX_NGRAM = 6;
/** Arabic prefixes glued to a word: "والرسوم", "بالفيزا", "للتفعيل". Tried off single words only. */
const AR_PREFIXES = ["وبال", "وال", "بال", "فال", "كال", "لل", "ال", "و", "ب", "ف", "ل"];

/** Keys that say nothing about the question: every message to Forsa's assistant mentions Forsa. */
const IGNORED_KEYS = new Set(["forsa", "فرصه", "فرصة"].map(normalizeKeyword));

/** Every word n-gram of the message (normalized), plus single words without a glued Arabic prefix. */
export function candidateKeys(message: string): string[] {
  const words = normalizeKeyword(message)
    .split(/[\s?؟!.,،:;()"'«»\[\]{}/\\|*_~`+=]+/u)
    .map((w) => w.replace(TRAILING_PUNCT, ""))
    .filter(Boolean);
  const keys = new Set<string>();
  for (let n = 1; n <= MAX_NGRAM; n++) {
    for (let i = 0; i + n <= words.length; i++) keys.add(words.slice(i, i + n).join(" "));
  }
  for (const w of words) {
    for (const p of AR_PREFIXES) {
      if (w.startsWith(p) && w.length - p.length >= 2) keys.add(w.slice(p.length));
    }
  }
  return [...keys].filter((k) => !IGNORED_KEYS.has(k));
}

// ---------------------------------------------------------------------------------------------------------
// Lookup

export type GraphLabel = "Intent" | "Terminology" | "MerchantSector" | "Location" | "AwarenessTopic" | "ContactInfo";
type Props = Record<string, unknown>;

type KeywordHit = {
  keyword: string;
  /** How many records this keyword points at: a keyword shared by many is weak evidence for each. */
  degree: number;
  label: GraphLabel;
  node: Props;
  /** The intent the record maps to (Terminology, Location, MerchantSector, ContactInfo). */
  mappedIntent: string | null;
};

const KEYWORD_HITS = `
  MATCH (k:Keyword) WHERE k.norm_key IN $keys
  MATCH (k)-[:MATCHES]->(x)
  WITH k, count(x) AS degree
  MATCH (k)-[:MATCHES]->(t)
  OPTIONAL MATCH (t)-[:MAPS_TO_INTENT|SUPPORTS_INTENT]->(mi:Intent)
  RETURN k.norm_key AS keyword, degree, labels(t)[0] AS label, properties(t) AS node, mi.intent_id AS mappedIntent`;

const AWARENESS_FOR = `
  MATCH (a:AwarenessTopic)-[:TRIGGERS_ON_INTENT]->(i:Intent) WHERE i.intent_id IN $ids
  RETURN DISTINCT a.awareness_id AS id, a.topic AS topic, i.intent_id AS intent
  LIMIT $limit`;

/** The placeholder intent src.py hangs unanswered terminology on. Never an answer. */
const PLACEHOLDER_INTENT = "NO_INTENT_YET";

export type GraphMatch = {
  /** Intent ids (S4_Q1 …), best first, with the keywords that matched each. */
  intents: { id: string; score: number; keywords: string[] }[];
  /** Records the message names directly: a kiosk, a sector, a term, an awareness topic, the contacts. */
  records: { label: GraphLabel; node: Props; keywords: string[] }[];
  /** Awareness topics src.py links to the best intents (TRIGGERS_ON_INTENT). */
  awareness: { id: string; topic: string; intent: string }[];
};

const keyOf = (label: GraphLabel, node: Props) =>
  `${label}:${String(node.intent_id ?? node.term_en ?? node.sector_id ?? node.kiosk_id ?? node.awareness_id ?? node.hotline)}`;

/**
 * What the content graph says a customer message is about. Throws GraphUnavailableError when Memgraph is down,
 * and returns empty lists when nothing matches or the graph isn't loaded.
 */
export async function matchMessage(message: string, limits = { intents: 3, records: 6, awareness: 1 }): Promise<GraphMatch> {
  const keys = candidateKeys(message);
  if (!keys.length) return { intents: [], records: [], awareness: [] };
  const hits = await runRead<KeywordHit>(KEYWORD_HITS, { keys });

  // Score: a longer keyword is stronger evidence, a keyword shared by many records is weaker. A record that maps to
  // an intent lends that intent half its weight ("Carrefour Maadi" is also evidence for "nearest location").
  const intents = new Map<string, { score: number; keywords: Set<string> }>();
  const records = new Map<string, { label: GraphLabel; node: Props; score: number; keywords: Set<string> }>();
  const credit = (id: string | null | undefined, score: number, keyword: string) => {
    if (!id || id === PLACEHOLDER_INTENT) return;
    const entry = intents.get(id) ?? { score: 0, keywords: new Set<string>() };
    entry.score += score;
    entry.keywords.add(keyword);
    intents.set(id, entry);
  };
  for (const h of hits) {
    const weight = h.keyword.split(" ").length / Math.max(1, h.degree);
    if (h.label === "Intent") {
      if (h.node.is_placeholder) continue;
      credit(String(h.node.intent_id), weight, h.keyword);
      continue;
    }
    const k = keyOf(h.label, h.node);
    const rec = records.get(k) ?? { label: h.label, node: h.node, score: 0, keywords: new Set<string>() };
    rec.score += weight;
    rec.keywords.add(h.keyword);
    records.set(k, rec);
    credit(h.mappedIntent, weight / 2, h.keyword);
  }

  const topIntents = [...intents.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limits.intents)
    .map(([id, e]) => ({ id, score: Math.round(e.score * 100) / 100, keywords: [...e.keywords] }));
  const topRecords = [...records.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limits.records)
    .map(({ label, node, keywords }) => ({ label, node, keywords: [...keywords] }));

  const named = new Set(topRecords.filter((r) => r.label === "AwarenessTopic").map((r) => String(r.node.awareness_id)));
  const awareness = topIntents.length
    ? (await runRead<{ id: string; topic: string; intent: string }>(AWARENESS_FOR, {
        ids: topIntents.map((i) => i.id),
        limit: int(limits.awareness + named.size),
      }))
        .filter((a) => !named.has(a.id))
        .slice(0, limits.awareness)
    : [];

  return { intents: topIntents, records: topRecords, awareness };
}
