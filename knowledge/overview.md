# Template overview

## What the template is

The agent template is a starting point for building a chat agent with LangChain and LangGraph in a Next.js app. It comes with a working agent graph, tools, on-demand skills, document search (RAG) over Markdown files with a Memgraph vector index, guards that keep the agent on topic and honest, a streaming chat page, a terminal chat, evals and unit tests.

The demo agent, Atlas, answers questions about the template itself from the documents in `knowledge/`. To build your own agent, run `npx create-viktor-agent my-agent` (or `npm run init` in a clone), then replace the identity, documents, tools and skills.

## Folder layout

- `lib/agent/identity.ts`: who the agent is: name, owner, purpose, what's in and out of scope, personality, reply language, chat greeting and suggestions.
- `lib/agent/config.ts`: the model provider and model, reasoning effort, call limits per turn, request limits, guard switches and RAG settings.
- `lib/agent/model.ts`: creates chat and embedding models for each provider (OpenRouter, OpenAI, Anthropic, Ollama).
- `lib/agent/prompt.ts`: the system prompt, the scope guard prompt, and the live `<context>` note.
- `lib/agent/agent.ts`: the LangGraph graph.
- `lib/agent/run.ts`: runs one turn and yields the events the user sees. Used by the API route and the terminal chat.
- `lib/agent/tools/`: the tools, grouped by data source, collected in `tools/index.ts`.
- `lib/agent/skills/`: the skills, one Markdown file each.
- `lib/agent/guards/`: the scope guard, reply guard and loop guard.
- `lib/agent/context.ts`, `auth.ts`, `events.ts`: per-request data, sign-in, and the stream protocol.
- `lib/rag/`: loading, chunking, embedding and searching the documents.
- `lib/graph/client.ts`: the Memgraph connection.
- `knowledge/`: the documents the agent searches.
- `app/api/chat/route.ts`: the streaming chat endpoint.
- `components/chat/`: the chat page, its state hook and a safe Markdown renderer.
- `scripts/`: terminal chat, evals, document sync and graph drawing.
- `packages/create-viktor-agent/`: the setup CLI that creates a new agent from the template.
- `evals/cases.ts` and `tests/`: behaviour checks against the real model, and unit tests.

## How a message flows

1. The chat page posts the conversation and the page state (`clientState`) to `POST /api/chat`.
2. The route checks the request (size, history length, rate limit), then calls `authenticate()` in `lib/agent/auth.ts` to turn credentials into a verified user.
3. `streamTurn()` in `lib/agent/run.ts` runs the graph: the guard node checks scope; the agent node calls the model with the tools bound; the tools node runs the tool calls; this repeats until the model replies without tool calls or the limits are reached, when the finish node writes a final answer without tools.
4. Events stream back as newline-delimited JSON: `text`, `status`, `action`, `denied`, `error` and `done`.
5. The page shows the text, shows status lines while tools run, and applies allowed actions (like `set_theme`), adding a receipt line under the reply for each.

## The graph

The graph is `guard → agent ⇄ tools`, with `agent → finish` when the call limits are reached. Run `npm run agent:graph` to draw it into `docs/agent-graph.md` with the current model, limits, tools and guard settings. To add a step, such as a planner, a reviewer or a human approval, add a node in `lib/agent/agent.ts` and route to it with `addEdge` or `addConditionalEdges`.
