# Troubleshooting

## The chat says the assistant isn't available

The API key for the chat provider is missing. The server log says which variable to set (for example `OPENROUTER_API_KEY is not set (CHAT_PROVIDER=openrouter)`). Add it to `.env.local` and restart `npm run dev`.

## npm run graph:docs fails

- "No API key for the embedding provider": set the key for `EMBEDDING_PROVIDER` (by default the chat provider, or OpenRouter when the chat provider is Anthropic) in `.env.local`.
- "MEMGRAPH_URL is not set": add it to `.env.local`, for example `MEMGRAPH_URL=bolt://localhost:7687`.
- A connection error: Memgraph isn't running, or the URL or password is wrong. For Docker, start it with `npm run graph:up`.
- "No documents": `knowledge/` has no `.md` files.

## Search answers from old documents

With `MEMGRAPH_URL` set, answers come from the database, not the files. After editing `knowledge/`, run `npm run graph:docs`. The log warns when the two differ. Without Memgraph, restart the server.

## The agent says the documents can't be reached

`MEMGRAPH_URL` is set but Memgraph didn't answer. Start it (`npm run graph:up`) or fix the URL. There is no fallback to the files; remove `MEMGRAPH_URL` to run without Memgraph.

## The log says "embeddings unavailable, using keyword search"

The embedding request failed (wrong key, wrong model name, network). Search still works by keywords, but less well. Check `EMBEDDING_PROVIDER` and `EMBEDDING_MODEL`.

## The agent refuses something it should answer

The scope guard judged it out of scope. Add the topic to `inScope` in `lib/agent/identity.ts`, and add an eval case for it. To check whether the guard or the prompt refused it, set `CHAT_SCOPE_GUARD=off` and try again.

## The agent says "Sorry, I couldn't make that change"

The reply guard caught a reply claiming a change that no change tool made, twice. Check that the tool is marked `metadata: CHANGE` and that it succeeded (a result with an `error` field counts as a failure). The server log shows the start of each rejected reply. If it wasn't a real claim, check that the server runs the current code (see above); the classifier that confirms claims should clear explanations.

## A code change has no effect

`npm start` serves the last production build and never picks up changes. Stop it and run `npm run build && npm start`, or use `npm run dev` while developing, which reloads on save. Changes to skills or documents need a restart in both cases.

## The agent says "Sorry, I couldn't finish that"

The turn reached the call limits without a reply. Look for a tool that keeps failing or a model looping between tools, and consider raising `maxModelCallsPerTurn` in `config.ts`.

## A new tool or skill isn't used

Restart the server. Check the tool is in `toolGroups` in `tools/index.ts`, or the skill file is in `lib/agent/skills/` with valid `---` front matter (`npm test` checks every skill loads). Then improve the description: it's how the model decides.

## The model doesn't support tools

Some models, especially small local ones, can't call tools. Pick a model with tool calling, such as `qwen3` on Ollama.
