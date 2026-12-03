# Configuration

## Environment variables

Copy `.env.example` to `.env.local`. Settings with defaults live in `lib/agent/config.ts`; the environment overrides them.

- `CHAT_PROVIDER`: `openrouter` (default), `openai`, `anthropic` or `ollama`.
- `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`: the key for the provider you use. Ollama needs none; set `OLLAMA_BASE_URL` if it isn't on `http://localhost:11434`.
- `CHAT_MODEL`: the model id. It must support tool calling. Defaults: `z-ai/glm-5.3-flash` on OpenRouter, `gpt-5-mini` on OpenAI, `claude-sonnet-5-5` on Anthropic, `qwen3` on Ollama.
- `CHAT_FALLBACK_MODELS`: OpenRouter only. Comma-separated models tried in order when the main one fails.
- `CHAT_EFFORT`: `low`, `medium` or `high` reasoning effort, for OpenRouter and OpenAI reasoning models.
- `SCOPE_GUARD_MODEL`: a cheaper model of the same provider for the scope classifier.
- `CHAT_SCOPE_GUARD=off`, `CHAT_REPLY_GUARD=off`: turn guards off.
- `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`: for document search.
- `MEMGRAPH_URI`, `MEMGRAPH_USER`, `MEMGRAPH_PASSWORD`: Memgraph. In development it defaults to `bolt://localhost:7687`; in production Memgraph is off unless `MEMGRAPH_URI` is set.
- `API_BASE_URL`: the base URL for the `api()` helper tools use to call your backend.
- `SITE_URL`: shown on the OpenRouter dashboard.

## Switching providers

Set `CHAT_PROVIDER` and that provider's key, then restart. `lib/agent/model.ts` is the only file that knows about providers; to add another (for example Google or Bedrock), install its LangChain package, add a case to `createChatModel` (and `createEmbeddings` if it embeds), and add it to the lists in `config.ts`.

## Settings in config.ts

- `maxOutputTokens`: the longest reply (4,096 tokens).
- `maxModelCallsPerTurn`, `maxToolCallsPerTurn`: the per-message budget.
- `rateLimit`: requests per window per IP.
- `guards`: `scope`, `reply`, `loop` and `stripEmoji` switches.
- `rag`: `knowledgeDir`, `topK`, `chunkSize`, `chunkOverlap`.

## Identity settings

`lib/agent/identity.ts` holds the name, owner, purpose, in-scope and out-of-scope lists, personality rules, `replyLanguage` ("the user's language" to mirror the user, or a language name to always use it), `timeZone`, greeting and suggestions.

## Page state

`clientStateSchema` in `lib/agent/context.ts` defines what the page sends with each message (the template sends the theme). Add fields your agent needs, such as the open record or the current page, and set them in `readClientState()` in `components/chat/use-chat.ts`. They reach the model in the `<context>` note and tools through `runtime.context.clientState`.
