# Guards and limits

## Scope guard

The scope guard (`lib/agent/guards/scope-guard.ts`) is a separate model call before the agent that answers only IN_SCOPE or OUT_OF_SCOPE, using the last six turns for context so short follow-ups are judged correctly. Out-of-scope messages get the fixed reply from `identity.ts` and the agent never runs. Its prompt is built from the `inScope` and `outOfScope` lists in `identity.ts`. It fails open: if the call errors, the agent runs and the system prompt's own scope rules apply. Turn it off with `CHAT_SCOPE_GUARD=off`. Set `SCOPE_GUARD_MODEL` to use a cheaper model for it.

## Reply guard

The reply guard (`lib/agent/guards/reply-guard.ts`) checks every model reply before the user sees it. The API route holds each reply's text until the guard's verdict, so a rejected reply never flickers on screen.

- Text written alongside a tool call ("Let me check…") is always dropped.
- Final replies run through `REPLY_CHECKS`. If a check fails, the model is asked once more with that check's correction. If the second reply still fails a check that has a fallback, the fallback text is shown instead.
- The built-in check, false change claim, catches replies that say the agent did something when no change tool succeeded in this turn. A pattern match finds suspected claims (quoted text and code are ignored), and a short classifier call confirms each one before the reply is rejected, so explaining a feature, quoting an example or giving instructions doesn't count as a claim. The classifier runs only when the pattern matches and no change tool ran, which is rare.

To add a rule that prompts alone don't hold (a reply language, a format, a forbidden promise), write a `ReplyCheck` with `name`, `fails(reply, messages)` (which may be async), `correction` and an optional `fallback`, and add it to `REPLY_CHECKS`. The file has a commented example that enforces English. Turn the guard off with `CHAT_REPLY_GUARD=off`.

## Loop guard

The loop guard (`lib/agent/guards/loop-guard.ts`) stops the model repeating the same lookup with the same arguments in one turn, which can otherwise use up the whole call budget. It applies only to tools with `metadata: LOOKUP`. The skipped call gets a note telling the model to answer with what it has or search differently.

## Call limits

Each user message may make at most `maxModelCallsPerTurn` model calls (8) and `maxToolCallsPerTurn` tool calls (12), set in `lib/agent/config.ts`. When a limit is reached, the finish node answers any pending tool calls with "not run" and asks the model for a final reply without tools, so the user still gets an answer.

## Request limits

The API route rejects messages over `maxMessageChars` (2,000), chats over `CHAT_LIMITS.maxMessages` (30 messages) and more than 15 requests a minute per IP address. The rate limiter is in memory per server; use a shared store such as Redis when you run several servers.

## Honest receipts and live context

- Every action the page applies shows as a green receipt line under the reply, written by the page, not the model. Receipts are sent back in later turns as "(Applied: …)", so the model can tell real changes from claims; any "(Applied: …)" the model writes itself is removed.
- Each model call gets a `<context>` note on the latest user message with live facts (signed in or not, page state), so the model doesn't rely on what earlier messages said.
- Emojis are stripped from streamed text (`guards.stripEmoji` in the config).
