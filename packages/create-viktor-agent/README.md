# create-viktor-agent

Create a chat agent built with LangChain + LangGraph in Next.js, set up for your product: an agent graph with guards, tools, on-demand skills, document search (RAG), a streaming chat page, a terminal chat, evals and unit tests.

```bash
npm create viktor-agent@latest my-agent
# or
npx create-viktor-agent my-agent
```

It asks:

1. **Agent name**, which also names the folder and package.
2. **Model provider**: OpenRouter, OpenAI, Anthropic or Ollama.
3. **API key** (hidden, Enter to skip). A pasted key is saved to `.env.local` (git-ignored).
4. **Describe the agent** in a few lines; the model drafts its identity, and you accept it, ask for changes or edit any field. Without a key (or if you press Enter), it asks for the purpose, what it helps with and what it refuses.
5. **Folder of Markdown documents** to answer from (Enter to skip).

Then it copies the template, installs dependencies, makes the first git commit and offers to start the terminal chat.

Everything else has a default and a flag: the provider's default model (`--model`), the template's documents moved to `docs/template-guide/` (`--docs`), no Memgraph (`--memgraph`), no demo tool (`--demo-tool`), this machine's time zone (`--time-zone`).

## Without prompts

```bash
npx create-viktor-agent my-agent --yes \
  --name Juno --owner "Acme Billing" \
  --purpose "helps Acme Billing customers understand invoices, plans and payments" \
  --provider anthropic --docs remove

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
| Without `--memgraph` | Removes `lib/graph`, `lib/rag/graph-store.ts`, the sync script, Docker Compose, `neo4j-driver`, the `graph:*` scripts and the Memgraph settings. `list_documents` and search read the files instead. |
| Without `--demo-tool` | Removes `set_theme`, its eval cases, and its scope line and suggestion |
| Documents folder | Its `.md` files are copied into `knowledge/` |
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
