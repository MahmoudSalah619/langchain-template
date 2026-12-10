# forsa-doc-agent

Forsa Assistant answers Forsa customers' questions in English, Arabic or Franco-Arabic, from Forsa's approved content only (US-CB-01, `docs/chat/identity.txt`). Built with LangChain + LangGraph in Next.js.

## Quick start

```bash
cp -n .env.example .env.local   # add OPENAI_API_KEY
npm run graph:up && npm run graph:sync   # Memgraph: keyword graph + document index (optional; needs Docker and uv)
npm run dev                     # http://localhost:3000
```

## Make it yours

1. **`lib/agent/identity.ts`**: scope (in and out), personality, reply language, greeting, suggestions.
2. **`knowledge/`**: generated from Forsa's approved content in `docs/chat` (the Q&A docx files and the keywords workbook). Don't edit it by hand: change the sources and run `python3 scripts/build-knowledge.py`.
3. **`lib/agent/tools/`**: your tools, added to `toolGroups` in `tools/index.ts`.
4. **`lib/agent/skills/`**: playbooks for multi-step request types.
5. **`lib/agent/auth.ts`**: verify users, if tools need them.
6. **`evals/cases.ts`**: your agent's expected behaviours.

The template's guide (how every part works) is in [`docs/template-guide/`](docs/template-guide/).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Web chat at http://localhost:3000 |
| `npm run chat` | The same agent in the terminal |
| `npm test` | Unit tests (no API key needed) |
| `npm run eval` | Behaviour checks against the real model (`npm run eval -- lang:` for one group) |
| `python3 scripts/build-knowledge.py` | Rebuild `knowledge/` from `docs/chat` |
| `npm run graph:up` | Start Memgraph (and Lab on http://localhost:3010) |
| `npm run graph:sync` | Load the content graph with `docs/chat/src.py`, then the document embeddings ([`docs/memgraph.md`](docs/memgraph.md)) |
| `npm run typecheck` | TypeScript |
| `npm run agent:graph` | Redraw [`docs/agent-graph.md`](docs/agent-graph.md) |
