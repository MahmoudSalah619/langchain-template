# Document search (RAG)

## How it works

The agent answers factual questions from Markdown documents in `knowledge/` with the `search_docs` tool, instead of from the model's memory.

1. `lib/rag/documents.ts` splits each file with LangChain's `RecursiveCharacterTextSplitter`: one chunk per `##` section, and a section longer than `rag.chunkSize` (1,000 characters by default) is split further with an overlap. The `#` title is kept on every chunk.
2. `lib/rag/embeddings.ts` turns text into vectors with the embedding provider in the config.
3. `lib/rag/search.ts` returns the `rag.topK` (5 by default) most similar sections.

## Where the vectors come from

Search tries three sources, in order:

1. Memgraph's vector index, if `npm run graph:docs` loaded the current documents. Each section carries a fingerprint of the documents and the embedding model, so an edited document that hasn't been synced again is never answered from the old copy.
2. Vectors built in memory on first use, when Memgraph is off, empty or out of date. This works with no setup and is fine for small document sets.
3. Keyword matching, when embeddings can't be used (no API key, or the request failed). It ranks sections by shared words, with rarer words counting more.

## Writing documents

- One topic per file, with a `#` title and `##` sections.
- Make each section stand on its own: a section is retrieved without its neighbours, so repeat the subject rather than writing "as above".
- Put the words users will search for in headings and first sentences.
- After editing documents, run `npm run graph:docs` (if you use Memgraph) and restart the server.

## Embedding providers

Set `EMBEDDING_PROVIDER` to `openrouter`, `openai` or `ollama`, and optionally `EMBEDDING_MODEL`. By default the embedding provider is the same as the chat provider; with Anthropic, which has no embeddings API, it is OpenRouter. Changing the embedding model changes the vectors' size, so run `npm run graph:docs` again; the sync rebuilds the vector index.

## Other sources

To search PDFs, web pages or a database, convert them to Markdown in `knowledge/`, or return `Chunk` objects from your own loader in `loadChunks()`. Everything downstream (embedding, Memgraph, search) works on chunks.
