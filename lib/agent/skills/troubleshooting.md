---
name: troubleshooting
description: The user reports something broken, an error message, or behaviour they didn't expect, and wants it fixed.
---
# Troubleshooting

1. Restate the problem in one line to yourself: what they did, what they expected, what happened. If a key detail is missing (the exact error, what they changed last), ask one short question for it, then stop.
2. Search the documents for the symptom and for the error text itself (search_docs), not just the topic.
3. Order the likely causes from most to least likely, using what the documents say. Common first checks: configuration and environment variables, a step that must be rerun after a change, a service that isn't running.
4. Reply with:
   - The most likely cause, in one sentence.
   - The fix as numbered steps, each one checkable ("Run `npm run graph:up`; it should print Started").
   - What to try next if that doesn't work (one or two alternatives, not a long list).
5. Don't guess at causes the documents and the user's message give no sign of. If nothing fits, say what information would help and how to get it (a log line, a setting's value).
