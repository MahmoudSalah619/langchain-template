import { HumanMessage, SystemMessage } from "langchain";
import { AI_CONFIG } from "../config";
import { createChatModel } from "../model";
import { SCOPE_GUARD_PROMPT } from "../prompt";

export type ChatTurn = { role: "user" | "assistant"; content: string };

/** How the classifier runs. Exported so the drawn graph (npm run agent:graph) can show it. */
export const SCOPE_GUARD_SETTINGS = {
  maxTokens: 1024,
  effort: "low",
  recentTurns: 6,
  /** A cheaper model of the same provider for the classifier, e.g. SCOPE_GUARD_MODEL=openai/gpt-5-nano. Defaults to the chat model. */
  model: process.env.SCOPE_GUARD_MODEL?.trim() || undefined,
} as const;

let classifier: ReturnType<typeof createChatModel> | null = null;
function getClassifier() {
  classifier ??= createChatModel(SCOPE_GUARD_SETTINGS);
  return classifier;
}

/** The classifier's verdict on the latest message. */
export type ScopeVerdict = "in_scope" | "out_of_scope" | "unclear";

/**
 * Layer 1 of scope enforcement: a separate model call that answers IN_SCOPE / OUT_OF_SCOPE / UNCLEAR.
 * UNCLEAR (gibberish, no request at all) gets the "Message not clear" notice (US-CB-01 AC 12), not the
 * out-of-scope one: those are different situations. Obvious cases ("g", emojis) never get here, language.ts
 * catches them first.
 * It sees the last few turns so short follow-ups ("and the other one?") are judged in context.
 * Layer 2 is the system prompt, which refuses anything that slips through.
 *
 * Fails open (in_scope) on errors: the agent's own rules still apply, and a provider outage
 * shouldn't be reported to the user as "I can't help with that".
 */
export async function classifyScope(history: ChatTurn[]): Promise<ScopeVerdict> {
  if (!AI_CONFIG.guards.scope || !history.length) return "in_scope";
  const recent = history.slice(-SCOPE_GUARD_SETTINGS.recentTurns);
  const latest = recent[recent.length - 1];
  const earlier = recent
    .slice(0, -1)
    .map((t) => `${t.role === "user" ? "User" : "Assistant"}: ${t.content.slice(0, 400)}`)
    .join("\n");

  try {
    const reply = await getClassifier().invoke([
      new SystemMessage(SCOPE_GUARD_PROMPT),
      new HumanMessage(
        `${earlier ? `<earlier_conversation>\n${earlier}\n</earlier_conversation>\n\n` : ""}` +
          `<latest_user_message>\n${latest.content}\n</latest_user_message>\n\nIN_SCOPE, OUT_OF_SCOPE or UNCLEAR?`,
      ),
    ]);
    // A provider content filter means this isn't something the assistant should touch.
    if (reply.response_metadata?.normalized_finish_reason === "content_filter") return "out_of_scope";
    return parseVerdict(reply.text);
  } catch (err) {
    console.error("[agent] scope guard failed, letting the agent decide:", err);
    return "in_scope";
  }
}

/** The verdict in the classifier's answer. OUT_OF_SCOPE contains IN_SCOPE's letters, so it's checked first. */
export function parseVerdict(text: string): ScopeVerdict {
  const t = text.toUpperCase();
  if (t.includes("OUT_OF_SCOPE")) return "out_of_scope";
  if (t.includes("UNCLEAR")) return "unclear";
  return "in_scope";
}
