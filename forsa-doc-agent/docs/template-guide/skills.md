# Skills

## What a skill is

A skill is a playbook for a kind of request that needs more than one tool call: which tools to use in what order, how to read the results, what to say, and what not to promise. The system prompt lists only each skill's name and one-line description. When a request matches, the agent calls `load_skill` and gets the full instructions for that reply. This keeps the always-on prompt short while each playbook can be detailed.

## Adding a skill

Create a Markdown file in `lib/agent/skills/`, for example `refund-request.md`. It's picked up automatically; there is no list to update. The file starts with a name and a description between `---` lines:

```md
---
name: refund-request
description: The user wants a refund, a return, or reports a damaged or wrong item.
---
# Handling refund requests

1. Find the order with list_orders …
```

- The name must be kebab-case. It's what the model passes to `load_skill`.
- The description says when to use the skill. Write it as the situations and user phrases that should trigger it.
- `{name}` and `{owner}` in the body become the agent's name and owner.
- Restart the dev server after adding or editing a skill.

## Writing a good playbook

Use numbered steps. Name the exact tools to call. Say how to handle missing information (ask one question, then stop). Say what the reply should look like. Say what the agent must never promise or do. Keep skills inside the agent's scope: the scope guard still refuses anything else.

## The built-in skills

- `answer-from-docs`: multi-part questions answered from the documents.
- `troubleshooting`: something is broken or an error appeared.
- `compare-options`: choosing between two to four options.
- `summarize`: summaries, overviews and key points.
