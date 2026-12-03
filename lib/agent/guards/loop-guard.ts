import { AIMessage, ToolMessage, type BaseMessage } from "langchain";
import type { ToolCall } from "@langchain/core/messages/tool";
import { AI_CONFIG } from "../config";
import { LOOKUP_TOOLS } from "../tools";
import { currentTurn } from "./turn";

/**
 * Stops the model from running the same lookup again and again in one turn.
 *
 * Seen in practice: a model didn't find what it wanted in the first page of results and repeated the
 * identical search until it hit the model-call limit, so the user got no answer. A lookup's data doesn't
 * change within a turn, so a repeat can't help: instead of running it, the model is told to answer with
 * what it has or search differently.
 *
 * Only tools marked `metadata: LOOKUP` are covered. Change tools can legitimately be called again.
 */

/** Same arguments in any key order. */
const key = (name: string, args: unknown) =>
  name + JSON.stringify(args, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

const REPEAT_NOTE =
  "You already ran this exact lookup in this turn and the result would be identical (see the earlier result). " +
  "Don't repeat it. Answer with what you have, or try a different query or another tool.";

/**
 * If `toolCall` repeats a lookup already answered in this turn, returns the note to send back instead of
 * running it. Otherwise null. Called by the graph's tools node (agent.ts) for each call.
 */
export function repeatedLookup(toolCall: ToolCall, messages: BaseMessage[], lookups: ReadonlySet<string> = LOOKUP_TOOLS): ToolMessage | null {
  if (!AI_CONFIG.guards.loop || !lookups.has(toolCall.name)) return null;

  const turn = currentTurn(messages);
  const answered = new Set(turn.filter((m) => ToolMessage.isInstance(m)).map((m) => (m as ToolMessage).tool_call_id));
  const wanted = key(toolCall.name, toolCall.args);
  const repeat = turn.some(
    (m) =>
      AIMessage.isInstance(m) &&
      (m.tool_calls ?? []).some((c) => c.id !== toolCall.id && c.id && answered.has(c.id) && key(c.name, c.args) === wanted),
  );
  if (!repeat) return null;

  console.warn(`[agent] repeated ${toolCall.name} call skipped`);
  return new ToolMessage({ content: REPEAT_NOTE, tool_call_id: toolCall.id ?? "", name: toolCall.name });
}
