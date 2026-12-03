# Memgraph

Memgraph is optional. The agent uses it for two things:

1. **The document vector index** for `search_docs`: `(:Document)-[:HAS_SECTION]->(:DocSection {embedding})`, loaded by `npm run graph:docs`. Without it, search builds vectors in memory on first use.
2. **Graph tools** over your own data (`lib/agent/tools/graph.ts`): relationship questions ("what's related to X", "who works with Y") answered with fixed, read-only Cypher.

## Local setup

```bash
npm run graph:up     # Memgraph on bolt://localhost:7687, Lab on http://localhost:3010
npm run graph:docs   # load knowledge/*.md and their embeddings
npm run graph:down   # stop; data stays in the mg_lib volume
```

Open Lab and run `MATCH p=(:Document)-[:HAS_SECTION]->() RETURN p;` to see the documents.

**Running two projects from this template at once:** both default to ports 7687, 7444 and 3010. Change the
host ports in one project's `docker-compose.yml` (for example `"7688:7687"`) and set `MEMGRAPH_URI=bolt://localhost:7688`
in its `.env.local`. Sharing one Memgraph is safe for reading, since search and `list_documents` only accept
sections synced from the current files. But `npm run graph:docs` replaces **all** `Document` and `DocSection` nodes, so two
projects syncing into one instance overwrite each other.

## Adding your own graph data

1. Write a sync script like `scripts/sync-docs.ts` that reads your data (API, database, files) and writes nodes
   and relationships with `MERGE`. Delete only your own labels before reloading, never everything.
2. Add an npm script for it (for example `"graph:sync": "tsx --env-file-if-exists=.env.local scripts/sync-graph.ts"`).
3. Add tools in `lib/agent/tools/graph.ts`. Each one runs a fixed query through `runRead(query, params)`. The model
   passes only parameter values. Pass integers for `LIMIT` with `int(n)`.
4. Catch `GraphUnavailableError` and return a result that tells the model what to use instead, so the agent still
   works when Memgraph is down.
5. If data in the graph is a snapshot (prices, stock, statuses), say so in the tool's result and tell the model to
   check the live source before quoting it.

## Production

Memgraph is off in production unless `MEMGRAPH_URI` is set (with `MEMGRAPH_USER` and `MEMGRAPH_PASSWORD`).
Run `npm run graph:docs` against it after each document change, for example in your deploy pipeline. The driver
fails fast (3-second connection timeout) so a down database never stalls a reply.
