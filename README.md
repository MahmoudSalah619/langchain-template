# Agent template

A starting point for chat agents built with **LangChain + LangGraph** in **Next.js**:

- **Agent graph**: `guard → agent ⇄ tools → finish`, with per-turn model and tool call limits ([diagram](docs/agent-graph.md)).
- **Pluggable models**: OpenRouter (default), OpenAI, Anthropic or Ollama, set by one env var.
- **Tools** that declare their kind (`LOOKUP` / `CHANGE`) so the guards know how to treat them, plus helpers for your API, status lines and page actions.
- **Skills**: Markdown playbooks loaded on demand, picked up automatically from `lib/agent/skills/`.
- **RAG** over `knowledge/*.md`: in memory with no setup, or entirely from Memgraph when `MEMGRAPH_URL` is set.
- **Guards**: an out-of-scope classifier, a reply guard (no false "Done!" claims; add your own checks), and a loop guard.
- **Streaming chat UI** with safe Markdown, receipts for real actions, and length limits. Plus a **terminal chat**, **evals** against the real model, and **unit tests**.

The demo agent, Atlas, answers questions about the template itself from `knowledge/`. Ask it how anything works.

## Quick start

```bash
npm install
cp .env.example .env.local      # add OPENROUTER_API_KEY (or set CHAT_PROVIDER + that provider's key)
npm run dev                     # http://localhost:3000
```

Optional, to run on Memgraph, set one variable in `.env.local`. The documents load themselves into an empty database.

```bash
npm run graph:up                        # Docker; skip for a hosted Memgraph
MEMGRAPH_URL=bolt://localhost:7687      # or bolt+s://user:password@host:7687
```

## Make a new agent

```bash
npx create-viktor-agent my-agent   # asks for the name, provider, API key, a description and your documents
```

Already cloned the repo? `npm run init` asks the same questions and sets up the clone in place.
The CLI lives in [`packages/create-viktor-agent`](packages/create-viktor-agent).

Then:

1. **`lib/agent/identity.ts`**: scope (in and out), personality, reply language, greeting, suggestions.
2. **`knowledge/`**: your documents, one topic per file, `##` sections.
3. **`lib/agent/tools/`**: your tools, added to `toolGroups` in `tools/index.ts`. Remove the demo `ui` group if unused.
4. **`lib/agent/skills/`**: playbooks for multi-step request types.
5. **`lib/agent/auth.ts`**: verify users, if tools need them.
6. **`evals/cases.ts`**: your agent's expected behaviours.

Full guide: [`knowledge/new-agent.md`](knowledge/new-agent.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Web chat at http://localhost:3000 |
| `npm run chat` | The same agent in the terminal |
| `npm test` | Unit tests (no API key needed) |
| `npm run eval` | Behaviour checks against the real model (`npm run eval -- <name filter>`) |
| `npm run typecheck` | TypeScript |
| `npm run agent:graph` | Redraw [`docs/agent-graph.md`](docs/agent-graph.md) |
| `npm run graph:up` / `graph:docs` / `graph:down` | Memgraph: start, load documents, stop ([docs](docs/memgraph.md)) |
| `npm run init` | Set up a clone as your agent (same as `create-viktor-agent --in-place`) |
| `npm run template:test` | Check that every setup option still produces a working project |

## Where things are

```
lib/agent/
  identity.ts      who the agent is (start here)
  config.ts        provider, model, limits, guard switches, RAG settings
  model.ts         chat + embedding models per provider (the only provider-aware file)
  prompt.ts        system prompt, scope-guard prompt, live <context> note
  agent.ts         the LangGraph graph
  run.ts           one turn → stream of events (used by the API route and the terminal chat)
  context.ts       per-request data and page state  ·  auth.ts  sign-in  ·  events.ts  stream protocol
  tools/           tools by data source; index.ts collects them
  skills/          *.md playbooks
  guards/          scope-guard, reply-guard, loop-guard
lib/rag/           chunking, embeddings, Memgraph vector search, in-memory search
lib/graph/         Memgraph client
knowledge/         documents the agent searches (here: the template's own docs)
app/api/chat/      streaming endpoint (NDJSON)
components/chat/   chat page, useChat hook, safe Markdown renderer
scripts/           chat, eval, sync-docs, draw-agent-graph
packages/          create-viktor-agent, the setup CLI
evals/  tests/     behaviour cases and unit tests
```

The detailed docs are the files in `knowledge/`: [overview](knowledge/overview.md), [tools](knowledge/tools.md),
[skills](knowledge/skills.md), [RAG](knowledge/rag.md), [guards](knowledge/guards.md),
[configuration](knowledge/configuration.md), [testing and deploying](knowledge/testing-and-deploying.md),
[troubleshooting](knowledge/troubleshooting.md). Setting up a new agent moves them to `docs/template-guide/` by default, so they stay
as a reference after you put your own documents in `knowledge/`.

## Next.js version

This uses Next.js 16, which differs from older versions. See `AGENTS.md`: read `node_modules/next/dist/docs/`
before changing Next-specific code.
