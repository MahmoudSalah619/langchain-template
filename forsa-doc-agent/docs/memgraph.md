# Memgraph

Memgraph holds two things, and `search_docs` uses both:

1. **Forsa's content graph**, loaded by [`docs/chat/src.py`](chat/src.py) from the keywords workbook
   (`npm run graph:load`). `src.py` is the reference: its schema, its validation and its `normalize_keyword()`.

   ```
   (:Keyword {norm_key})-[:MATCHES]->(:Intent | :Terminology | :MerchantSector | :Location | :AwarenessTopic | :ContactInfo)
   (:Terminology | :Location | :ContactInfo)-[:MAPS_TO_INTENT]->(:Intent)
   (:MerchantSector)-[:SUPPORTS_INTENT]->(:Intent)
   (:AwarenessTopic)-[:TRIGGERS_ON_INTENT]->(:Intent)
   (:Intent)-[:BELONGS_TO_SECTION]->(:Section)
   ```

2. **The document vector index**: `(:Document)-[:HAS_SECTION]->(:DocSection {embedding})` built from
   `knowledge/*.md` (`npm run graph:docs`).

## How retrieval works

`search_docs` (lib/rag/forsa-retrieval.ts):

1. **Keyword graph** (lib/graph/forsa.ts). The customer's message as they wrote it, plus the model's query, is cut
   into word n-grams. Each is normalized with a TypeScript port of `normalize_keyword()` and looked up as a
   `Keyword`. Hits are scored (longer keywords count more; keywords shared by many records count less) and become:
   - an **Intent** → its approved Q&A section in `knowledge/` (the docx answer, see below),
   - a **Location** → the kiosk record straight from the graph (address, hours, map link),
   - a **Terminology / MerchantSector / AwarenessTopic / ContactInfo** → its section in `knowledge/`,
   - plus one awareness tip `src.py` links to the best intent (`TRIGGERS_ON_INTENT`), marked "mention only if it fits".
2. **Embeddings**: Memgraph's vector index (in-memory vectors when Memgraph is down or out of date) ranks passages
   by meaning.
3. **Fusion**: the two rankings are merged with reciprocal rank fusion. A passage both found goes first; when they
   disagree the embedding pick leads, because one shared keyword can point at the wrong question (e.g. "القسط الشهري"
   is a keyword of "how do I check my dues", not of "what's the deadline"). Graph-only hits are kept.

Each passage says why it was returned (`via`). If Memgraph is down, search still works on embeddings alone.

**Answers come from `knowledge/`, not from `Intent.answer_en/answer_ar`.** The workbook's Answers sheet is older than
the Q&A docx files (its early-settlement answer lacks the "no overdue amounts" condition), so the graph is used to
find *which* question was asked, and the docx text answers it. Fix the workbook's Answers sheet to make them agree.

**Keep the normalizers identical.** `Keyword.norm_key` was built by the Python function. After changing either
`normalize_keyword()` in `src.py` or `normalizeKeyword()` in `lib/graph/forsa.ts`, change the other and check them
against every workbook keyword (tests/forsa-graph.test.ts has fixed cases).

## Commands

```bash
npm run graph:up     # Memgraph on bolt://localhost:7687, Lab on http://localhost:3010
npm run graph:sync   # both loads below, in this order
npm run graph:load   # src.py --reset: wipes the database, loads and validates the content graph (needs uv)
npm run graph:docs   # knowledge/*.md and their embeddings (needs the embedding API key)
npm run graph:down   # stop; data stays in the volume
```

`graph:load` passes `--reset` because `src.py`'s validation fails on any label it didn't create (the document
nodes), so it must run on an empty database. That wipes the document index too: always run `graph:docs` after it,
or use `graph:sync`. Until then, search builds vectors in memory and still works.

After changing the source files in `docs/chat`: `python3 scripts/build-knowledge.py && npm run graph:sync`.

In Lab, `MATCH p=(:Keyword)-[:MATCHES]->(:Intent {intent_id: "S4_Q1"}) RETURN p;` shows what customers say for one question.

## Production

Memgraph is off in production unless `MEMGRAPH_URI` is set (with `MEMGRAPH_USER` and `MEMGRAPH_PASSWORD`; `src.py`
reads the same variables). Run `graph:sync` against it after each content change. The driver fails fast
(3-second connection timeout), so a down database never stalls a reply: search falls back to embeddings.
