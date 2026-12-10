import { AIMessage, HumanMessage, SystemMessage, ToolMessage, type BaseMessage } from "langchain";
import { AI_CONFIG } from "../config";
import type { ToolStreamPayload } from "../events";
import { NOTICES } from "../identity";
import { LANGUAGE_NAMES, replyLanguage, replyScript } from "../language";
import { createChatModel } from "../model";
import { CHANGE_TOOLS } from "../tools";
import { currentTurn, isToolError } from "./turn";

/**
 * Checks each model reply before the user sees it. The API route holds every model call's text until this
 * guard's verdict, so a rejected reply never appears and then vanishes.
 *
 * - Text written alongside a tool call is dropped: it's narration ("Let me check…") or a claim made
 *   before the tool has run ("Done!"), which may still fail. The reply after the tool results says what happened.
 * - A final reply is run through REPLY_CHECKS. If any fails, the model is asked once more with each failed
 *   check's correction. If the second reply still fails a check that has a fallback, the fallback is sent instead.
 *
 * Add a check to REPLY_CHECKS for any rule prompts alone don't hold (a language, a format, a forbidden
 * promise). Each one is a function of the reply and the conversation (it may be async, e.g. to ask a
 * classifier); see tests/reply-guard.test.ts.
 */

export type ReplyCheck = {
  name: string;
  /** True when the reply breaks the rule. `messages` is the conversation the model saw, without the system prompt. */
  fails: (reply: string, messages: BaseMessage[]) => boolean | Promise<boolean>;
  /** Sent to the model, as if from the user, to get a better reply. */
  correction: string;
  /** Shown instead if the retry fails too. Without one, the retry's reply stands. */
  fallback?: string;
};

// ---------------------------------------------------------------------------------------------------------
// False change claims. Models say "Done, I've switched it!" without calling the tool, especially when earlier
// replies in the history did. Prompt rules alone don't stop it.

/** Sentences that say a change already happened. */
const CHANGE_CLAIMS: RegExp[] = [
  /\bi(?:'ve| have)?\s+(?:just\s+|now\s+|also\s+)?(?:added|updated|set|changed|switched|removed|deleted|saved|created|enabled|disabled|turned|sent|cancell?ed|scheduled|booked)\b/i,
  /\b(?:has|have|was|were)\s+(?:been\s+)?(?:added|updated|changed|switched|removed|deleted|saved|created|enabled|disabled|sent|cancell?ed|scheduled|booked)\b/i,
  /^\W*(?:done|all set)\b/im,
];

/**
 * "If you have changed the key, …" states a condition, not something that happened (how-to answers are full
 * of these), so "if", "unless", "once", "after" and "when" clauses are dropped, up to the next punctuation, before matching.
 */
const withoutConditions = (text: string) => text.replace(/\b(?:if|unless|once|after|when|whether)\b[^.,;:!?\n]*/gi, " ");

/**
 * Quoted text is an example, not something the agent says it did: explaining this very guard produced
 * `catches false change claims like "Done, I've switched it"`, which was replaced by the fallback. Code
 * blocks, code spans, double quotes (straight and curly), curly single quotes and "> " quote lines are
 * removed before matching. Straight single quotes are left alone, because they're also apostrophes (I've).
 */
const withoutQuotes = (text: string) =>
  text
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/"[^"\n]*"|“[^”\n]*”|‘[^’\n]*’/g, " ")
    .replace(/^\s*>.*$/gm, " ");

export const claimsChange = (text: string) => {
  const stated = withoutConditions(withoutQuotes(text));
  return CHANGE_CLAIMS.some((p) => p.test(stated));
};

/** Whether a change tool succeeded since the latest user message. */
export function changedThisTurn(messages: BaseMessage[], changeTools: ReadonlySet<string> = CHANGE_TOOLS) {
  return currentTurn(messages).some((m) => ToolMessage.isInstance(m) && !!m.name && changeTools.has(m.name) && !isToolError(m));
}

/**
 * The regex above only suspects a claim: it can't tell "I've switched it to dark mode" from an explanation of
 * how switching works. So a suspected claim with no change behind it is confirmed by a small classifier call
 * before the reply is rejected. This runs only in that case, which is rare: most replies never match the regex.
 */
const CLAIM_CLASSIFIER_PROMPT = `You check one assistant reply. Decide whether the assistant says that it ITSELF has already performed an action or made a change for the user in this conversation (for example "I've switched the page to dark mode", "Done, your ticket is created", "I updated your settings").

These are NOT claims: explaining how something works, describing what a feature or guard does, quoting or giving examples of phrases, instructions for the user, hypotheticals, and statements about what the assistant can or will do.

Answer with exactly one word: CLAIM or NO_CLAIM.`;

let claimClassifier: ReturnType<typeof createChatModel> | null = null;

export async function confirmsClaim(reply: string, messages: BaseMessage[]): Promise<boolean> {
  claimClassifier ??= createChatModel({ maxTokens: 1024, effort: "low", model: process.env.SCOPE_GUARD_MODEL?.trim() || undefined });
  // The user's latest message: the one just before this turn's messages.
  const asked = messages[messages.length - currentTurn(messages).length - 1]?.text ?? "";
  try {
    const verdict = await claimClassifier.invoke([
      new SystemMessage(CLAIM_CLASSIFIER_PROMPT),
      new HumanMessage(`<user_message>\n${asked.slice(0, 1000)}\n</user_message>\n\n<assistant_reply>\n${reply.slice(0, 4000)}\n</assistant_reply>\n\nCLAIM or NO_CLAIM?`),
    ]);
    return !verdict.text.toUpperCase().includes("NO_CLAIM");
  } catch (err) {
    // Fail closed: without a verdict, trust the regex, since a false "Done" is worse than one retry.
    console.error("[agent] claim classifier failed, trusting the pattern match:", err instanceof Error ? err.message : err);
    return true;
  }
}

export const falseChangeClaim: ReplyCheck = {
  name: "false change claim",
  // An agent without change tools can't change anything, and its "I've updated the summary" is just talk.
  fails: async (reply, messages) =>
    CHANGE_TOOLS.size > 0 && claimsChange(reply) && !changedThisTurn(messages) && (await confirmsClaim(reply, messages)),
  correction:
    "[Automatic check, not from the user] Your last reply says something was done or changed, but no tool made a " +
    "change in this turn. If the user asked for a change, call the right tool now. Otherwise reply again without " +
    "claiming any change, and say plainly what the current state is. Don't mention this check.",
  fallback: "Sorry, I couldn't make that change. Please try again.",
};

// ---------------------------------------------------------------------------------------------------------
// Reply language (US-CB-01): the reply must be in the language of the customer's latest message, and
// Franco-Arabic gets Arabic script. Models drift back to the earlier language or answer Franco in Franco.

/** The language the reply should be in, from the customer's messages in the conversation. */
const expectedLanguage = (messages: BaseMessage[]) =>
  replyLanguage(messages.filter((m) => HumanMessage.isInstance(m)).map((m) => m.text));

export const wrongLanguage: ReplyCheck = {
  name: "wrong language",
  fails: (reply, messages) => {
    const script = replyScript(reply);
    return script !== null && script !== expectedLanguage(messages);
  },
  // Static text: the check can't know the language here, so the correction names both.
  correction:
    "[Automatic check, not from the user] Your last reply is in the wrong language. Follow the <language> note on " +
    `the latest user message: write the same reply again in that language (${LANGUAGE_NAMES.en} or ${LANGUAGE_NAMES.ar}). ` +
    "Franco-Arabic messages always get Arabic script. Don't mention this check.",
};

// ---------------------------------------------------------------------------------------------------------
// Answers without a search. Asked about a failed payment, the model skipped search_docs and invented reasons
// and steps ("it may take some time to reflect"), whatever the prompt and the skill said. A substantive reply
// must come after a search this turn. Greetings, thanks and the fixed notices are short or exempt.

/** Longer than a greeting or a thank-you, or written as steps. */
const SUBSTANTIVE_CHARS = 280;
const looksSubstantive = (reply: string) => reply.trim().length > SUBSTANTIVE_CHARS || /^\s*(?:\d+[.)]|[-*])\s+\S/m.test(reply);

/** The fixed notices list the topics as steps-like lines; they aren't answers. */
const NOTICE_TITLES = Object.values(NOTICES).flatMap((n) => [n.title.en, n.title.ar]);
const isNotice = (reply: string) => NOTICE_TITLES.some((t) => reply.includes(t));

export const searchedThisTurn = (messages: BaseMessage[]) =>
  currentTurn(messages).some((m) => ToolMessage.isInstance(m) && m.name === "search_docs");

export const ungroundedAnswer: ReplyCheck = {
  name: "answer without search",
  fails: (reply, messages) => looksSubstantive(reply) && !isNotice(reply) && !searchedThisTurn(messages),
  correction:
    "[Automatic check, not from the user] Your last reply gives information, but you didn't search Forsa's documents " +
    "in this turn. Call search_docs now, then answer only from the passages. For a problem with the customer's own " +
    "account or a transaction, don't suggest causes, delays or fixes the passages don't state: acknowledge it, share " +
    "what applies, and give the Customer Support hotline from the documents. Don't mention this check.",
};

export const REPLY_CHECKS: ReplyCheck[] = [falseChangeClaim, wrongLanguage, ungroundedAnswer];

// ---------------------------------------------------------------------------------------------------------

type Writer = ((chunk: ToolStreamPayload) => void) | undefined;

/** The checks a final reply fails. */
export async function failedChecks(response: AIMessage, messages: BaseMessage[], checks: ReplyCheck[] = REPLY_CHECKS) {
  if (response.tool_calls?.length) return [];
  const results = await Promise.all(checks.map((c) => c.fails(response.text, messages)));
  return checks.filter((_, i) => results[i]);
}

/**
 * Runs one model call through the guard. `call` makes the model call for the given messages; `messages` is
 * the conversation it sees (without the system prompt). `writer` is the graph's custom stream, where the
 * verdict goes: "keep" releases the held text, "drop" discards it (and can send a fixed replacement).
 */
export async function guardedModelCall(
  call: (messages: BaseMessage[]) => Promise<AIMessage>,
  messages: BaseMessage[],
  writer: Writer,
  checks: ReplyCheck[] = AI_CONFIG.guards.reply ? REPLY_CHECKS : [],
): Promise<AIMessage> {
  const verdict = (keep: boolean, replacement?: string) => writer?.({ type: "review", keep, replacement });
  const first = await call(messages);

  if (first.tool_calls?.length) {
    verdict(false);
    return first;
  }
  const failed = await failedChecks(first, messages, checks);
  if (!failed.length) {
    verdict(true);
    return first;
  }

  verdict(false);
  const snippet = first.text.replace(/\s+/g, " ").slice(0, 200);
  console.warn(`[agent] reply rejected (${failed.map((c) => c.name).join(", ")}); asking the model again. Reply began: ${snippet}`);
  const second = await call([...messages, first, new HumanMessage(failed.map((c) => c.correction).join("\n\n"))]);
  // The retry called a tool (to make the change for real): same rule as above, its text is dropped.
  if (second.tool_calls?.length) {
    verdict(false);
    return second;
  }

  const stillFailed = (await failedChecks(second, messages, checks)).find((c) => c.fallback);
  if (!stillFailed) {
    verdict(true);
    return second;
  }
  // This reply doesn't come from a model call, so the route sends it as the replacement.
  console.warn(`[agent] reply still failed "${stillFailed.name}"; sending the fallback`);
  verdict(false, stillFailed.fallback);
  return new AIMessage({ content: stillFailed.fallback!, id: second.id });
}
