# Building a new agent from the template

## Steps

1. Copy the template: on GitHub use "Use this template", or run `git clone` and delete the `.git` folder, then `git init`.
2. Run `npm install`, then `npm run init`. It asks for the assistant's name, what it belongs to, its purpose and a package name, rewrites those lines, and can move the template's own documents from `knowledge/` to `docs/template-guide/`.
3. Copy `.env.example` to `.env.local` and add the API key for your provider (see the configuration document).
4. Edit `lib/agent/identity.ts`: the in-scope and out-of-scope lists, personality, reply language, greeting and suggestions. The system prompt and the scope guard are built from these.
5. Write your documents in `knowledge/`: one topic per Markdown file, a `#` title, and `##` sections. Each section becomes one searchable chunk.
6. Add your tools in `lib/agent/tools/` and your skills in `lib/agent/skills/`. Remove the demo `set_theme` tool and the `ui` group if you don't need them.
7. If tools need the user's identity, implement `authenticate()` in `lib/agent/auth.ts` and send the credential from `components/chat/use-chat.ts`.
8. Replace the cases in `evals/cases.ts` with your agent's behaviours.
9. Run `npm test`, `npm run chat` to try it in the terminal, `npm run eval`, and `npm run dev` for the web chat at http://localhost:3000.
10. Optional: start Memgraph with `npm run graph:up` and load the documents with `npm run graph:docs`.

## What to change first

The identity and the documents decide most of the agent's behaviour. Tools decide what it can do. Skills are for request types that need a multi-step procedure. Guards and limits usually need no changes at first: tune them once evals or real conversations show a problem.

## Keeping it small

Every tool description and skill description is sent with every model call, so each one costs tokens and attention. Prefer a few well-described tools to many narrow ones, and put long procedures in skills, which load only when needed.
