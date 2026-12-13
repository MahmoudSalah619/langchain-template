# Document search (RAG)

## How it works

The agent answers factual questions from Markdown documents in `knowledge/` with the `search_docs` tool, instead of from the model's memory.

1. `lib/rag/documents.ts` splits each file with LangChain's `RecursiveCharacterTextSplitter`: one chunk per `##` section, and a section longer than `rag.chunkSize` (1,000 characters by default) is split further with an overlap. The `#` title is kept on every chunk.
2. `lib/rag/embeddings.ts` turns text into vectors with the embedding provider in the config.
3. `lib/rag/search.ts` returns the `rag.topK` (5 by default) most similar sections.

## Where the vectors come from

With `MEMGRAPH_URL` set, search uses only Memgraph's vector index. An empty database is filled from `knowledge/` on first use; after that the database is the source of truth, and `npm run graph:docs` replaces its documents. If Memgraph can't be reached, the agent says so.

Without `MEMGRAPH_URL`:

1. Vectors are built in memory on first use. This works with no setup and is fine for small document sets.
2. Keyword matching is used when embeddings can't be (no API key, or the request failed). It ranks sections by shared words, with rarer words counting more.

## Writing documents

- One topic per file, with a `#` title and `##` sections.
- Make each section stand on its own: a section is retrieved without its neighbours, so repeat the subject rather than writing "as above".
- Put the words users will search for in headings and first sentences.
- After editing documents, run `npm run graph:docs` (with Memgraph) or restart the server (without it).

## Embedding providers

Set `EMBEDDING_PROVIDER` to `openrouter`, `openai` or `ollama`, and optionally `EMBEDDING_MODEL`. By default the embedding provider is the same as the chat provider; with Anthropic, which has no embeddings API, it is OpenRouter. Changing the embedding model changes the vectors' size, so run `npm run graph:docs` again; the sync rebuilds the vector index.

## Other sources

To search PDFs, web pages or a database, convert them to Markdown in `knowledge/`, or return `Chunk` objects from your own loader in `loadChunks()`. Everything downstream (embedding, Memgraph, search) works on chunks.
