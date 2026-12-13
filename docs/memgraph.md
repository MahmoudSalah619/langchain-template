# Memgraph

Memgraph is optional, and one variable turns it on:

```bash
MEMGRAPH_URL=bolt://localhost:7687                  # Docker
MEMGRAPH_URL=bolt+s://user:password@host:7687       # hosted; percent-encode special characters
```

When it's set, the agent depends on it completely: `search_docs` and `list_documents` read only from Memgraph,
and if it can't be reached they report that instead of answering from the files. Without it, both read `knowledge/`.

The documents are stored as `(:Document)-[:HAS_SECTION]->(:DocSection {embedding})`:

- An empty database is filled from `knowledge/` on first use.
- A database that already has documents is used as it is. `npm run graph:docs` replaces them.

Graph tools over your own data (`lib/agent/tools/graph.ts`) answer relationship questions ("what's related to X",
"who works with Y") with fixed, read-only Cypher.

## Local setup

```bash
npm run graph:up     # Memgraph on bolt://localhost:7687, Lab on http://localhost:3010
                     # then set MEMGRAPH_URL=bolt://localhost:7687 in .env.local
npm run dev
npm run graph:down   # stop; data stays in the mg_lib volume
```

Open Lab and run `MATCH p=(:Document)-[:HAS_SECTION]->() RETURN p;` to see the documents.

**Running two projects from this template at once:** both default to ports 7687, 7444 and 3010. Change the
host ports in one project's `docker-compose.yml` (for example `"7688:7687"`) and set `MEMGRAPH_URL=bolt://localhost:7688`
in its `.env.local`. Don't point two projects at one Memgraph: each would read the other's documents.

## Adding your own graph data

1. Write a sync script like `scripts/sync-docs.ts` that reads your data (API, database, files) and writes nodes
   and relationships with `MERGE`. Delete only your own labels before reloading, never everything.
2. Add an npm script for it (for example `"graph:sync": "tsx --env-file-if-exists=.env.local scripts/sync-graph.ts"`).
3. Add tools in `lib/agent/tools/graph.ts`. Each one runs a fixed query through `runRead(query, params)`. The model
   passes only parameter values. Pass integers for `LIMIT` with `int(n)`.
4. Wrap the tool in `safely()`. If Memgraph can't be reached, the model is told to say so.
5. If data in the graph is a snapshot (prices, stock, statuses), say so in the tool's result and tell the model to
   check the live source before quoting it.

## Production

Set `MEMGRAPH_URL`. After a document changes, run `npm run graph:docs` against it, for example in your deploy
pipeline. The driver fails fast (3-second connection timeout) so a down database never stalls a reply.
