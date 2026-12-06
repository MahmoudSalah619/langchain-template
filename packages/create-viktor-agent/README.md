# create-viktor-agent

Create a chat agent built with LangChain + LangGraph in Next.js, set up for your product: an agent graph with guards, tools, on-demand skills, document search (RAG), a streaming chat page, a terminal chat, evals and unit tests.

```bash
npm create viktor-agent@latest my-agent
# or
npx create-viktor-agent my-agent
```

It asks for:

- the model provider (OpenRouter, OpenAI, Anthropic or Ollama) and, optionally, a model id;
- what to do with the template's own documents in `knowledge/`: move them to `docs/template-guide/`, keep them, or delete them;
- whether to include Memgraph (a vector index in Docker; search works without it) and the demo `set_theme` tool;
- the agent's identity, in one of two ways:
  - **Write it yourself:** name, owner, purpose, what it helps with and refuses, personality rules, reply language, greeting and suggested first messages. Each field comes with a suggestion you can keep with Enter.
  - **Describe it in a few lines:** the chosen provider drafts every field from your brief (drafting models: `z-ai/glm-5.3-flash` on OpenRouter, `gpt-5-mini` on OpenAI, `claude-opus-5-5` on Anthropic, `qwen3` on Ollama, or the model you picked). You see the draft and can accept it, ask for changes, or edit any field. It uses the provider's key from the environment, or asks you to paste one (hidden), and can save it to the new project's `.env.local`.

Then it copies the template, applies the answers, installs dependencies, redraws `docs/agent-graph.md` and makes the first git commit.

## Without prompts

```bash
npx create-viktor-agent my-agent --yes \
  --name Juno --owner "Acme Billing" \
  --purpose "helps Acme Billing customers understand invoices, plans and payments" \
  --provider anthropic --docs remove --no-memgraph --no-demo-tool

npx create-viktor-agent my-agent --config agent.json --yes

# Draft the identity from a brief, no questions (needs the provider's key in the environment)
OPENAI_API_KEY=... npx create-viktor-agent my-agent --yes --provider openai \
  --identity-brief "Answers our allotment club members' questions about plots, events and rules. Warm, brief."
```

With `--identity-brief`, fields you also set with flags or `--config` (say `--name`) keep your value instead of the draft's.

A JSON file can also set what flags can't: `inScope`, `outOfScope`, `personality`, `suggestions` and `greeting` (and `identityBrief`, like the flag). See [`examples/agent.json`](examples/agent.json). Flags win over the file. Run `npx create-viktor-agent --help` for every flag.

In a clone of the template repo, `npm run init` runs the same setup on the clone itself (`--in-place`).

## What gets changed

| Setting | Where |
| --- | --- |
| Name, owner, purpose, greeting, reply language, time zone | `lib/agent/identity.ts`; the owner is also `siteName` in `lib/agent/config.ts` |
| Personality | `lib/agent/identity.ts`; the template's rules are kept unless you write or draft new ones |
| Scope and suggestions | `lib/agent/identity.ts`. The template's lists describe the template itself, so unless you keep its documents, they're replaced with lists about your owner (or the ones from your config file). |
| Provider and model | `.env.example`: `CHAT_PROVIDER`, the right API key line, `CHAT_MODEL`. A key you pasted goes to `.env.local` (mode 600, git-ignored), if you agree. |
| Template documents | `knowledge/` gets a placeholder `about.md`; the eval cases that ask about the template are dropped |
| `--no-memgraph` | Removes `lib/graph`, `lib/rag/graph-store.ts`, the sync script, Docker Compose, `neo4j-driver`, the `graph:*` scripts and the Memgraph settings. `list_documents` and search read the files instead. |
| `--no-demo-tool` | Removes `set_theme`, its eval cases, and its scope line and suggestion |
| Project name | `package.json`, `package-lock.json`, Docker Compose names, a new `README.md` |

## Maintaining the template

The template is the repository root; this package holds only the CLI. Code that belongs to an optional part sits between marker lines, in the comment style of the file:

```ts
// <feature:memgraph>
import { searchGraph } from "./graph-store";
// </feature:memgraph>
```

The features are `memgraph`, `demoTool` and `templateDocs` (on when the template's documents stay in `knowledge/`). The CLI drops marked lines for features that are off and always removes the markers. Whole files for each feature are listed in `src/customize.mjs`.

```bash
npm test                 # create several setups, then type-check and unit-test each one;
                         # identity drafting runs against a local mock of the provider APIs
npm run build:template   # copy the repo into template/ (runs automatically on npm pack / publish)
```
