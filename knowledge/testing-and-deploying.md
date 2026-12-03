# Testing and deploying

## Commands

- `npm run dev`: the web chat at http://localhost:3000.
- `npm run chat`: chat in the terminal with the same graph, guards and tools. `/new` starts over, `/exit` quits.
- `npm test`: unit tests for the guards, RAG helpers, Markdown renderer and project content. No API key or network needed.
- `npm run eval`: behaviour checks in `evals/cases.ts` against the real model. `npm run eval -- refuses` runs only cases whose name contains "refuses". Exits with code 1 if any case fails.
- `npm run typecheck`: TypeScript checks.
- `npm run agent:graph`: draws the graph into `docs/agent-graph.md`.
- `npm run graph:up`, `npm run graph:docs`, `npm run graph:down`: start Memgraph, load the documents, stop it.

## Writing eval cases

Each case in `evals/cases.ts` has a `name`, an `input` (one message or a whole conversation) and expectations: `denied`, `tools` that must be called, `notTools`, `contains` (an array inside means any one of the words) and `notContains`. Keep expectations loose, since model output varies, and run a failing case twice before trusting it. Add a case for every behaviour you care about and every bug you fix, and run the evals after changing the prompt, the model, a tool or a skill.

## Deploying

- The app is a normal Next.js app: deploy it anywhere Next.js runs. Set the provider's key and any other variables in the host's environment.
- `next.config.ts` lists `knowledge/` and `lib/agent/skills/` in `outputFileTracingIncludes`, so the files the agent reads at runtime are deployed with the chat route. Add any other folder the agent reads.
- `maxDuration` in `app/api/chat/route.ts` (60 seconds) tells the host how long a turn may run.
- The rate limiter is in memory per server instance. With several instances, move it to a shared store.
- Memgraph is optional in production: without `MEMGRAPH_URI`, search builds vectors in memory on first use. For a managed Memgraph, set `MEMGRAPH_URI`, `MEMGRAPH_USER` and `MEMGRAPH_PASSWORD`, and run `npm run graph:docs` against it after each document change (for example in CI).
