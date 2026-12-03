import { AIMessage, AIMessageChunk, HumanMessage } from "langchain";
import { RECURSION_LIMIT, REPLY_NODES, getAgent } from "./agent";
import { AI_CONFIG } from "./config";
import type { ChatContext } from "./context";
import { USER_MESSAGES, describeProviderError } from "./errors";
import type { ChatStreamEvent, GraphStreamPayload } from "./events";

/**
 * Runs one turn of the agent and yields the events the user should see. The API route sends them as
 * NDJSON; the terminal chat (npm run chat) prints them. Same behaviour in both.
 */

export type ChatMessage = { role: "user" | "assistant"; content: string };

/**
 * Removes emojis (and one space before each run of them). The prompt forbids them, but models copy them from
 * the history. It works per streamed chunk: emoji code points, skin tones, variation selectors and joiners are
 * removed one by one, so a sequence split across chunks is still removed. ©, ® and ™ are kept.
 */
const EMOJI_RUN = /[ \t]?(?:[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}])+/gu;
export const stripEmoji = (text: string) => text.replace(EMOJI_RUN, (run) => (/[©®™]/.test(run) ? run.replace(/[^\s©®™]/gu, "") : ""));

const clean = (text: string) => (AI_CONFIG.guards.stripEmoji ? stripEmoji(text) : text);

export async function* streamTurn(
  messages: ChatMessage[],
  context: ChatContext,
  signal?: AbortSignal,
): AsyncGenerator<ChatStreamEvent> {
  try {
    const history = messages.map((m) => (m.role === "user" ? new HumanMessage(m.content) : new AIMessage(m.content)));
    const graphStream = await getAgent().stream(
      { messages: history },
      { context, streamMode: ["messages", "custom"], signal, recursionLimit: RECURSION_LIMIT },
    );

    // Text from the current model call is held here, not streamed, until the reply guard's verdict
    // (guards/reply-guard.ts). Narration before a tool call and rejected replies are dropped before the
    // user sees them, so a reply never appears and then vanishes.
    let held = "";
    let shown = 0;
    let denied = false;
    const release = (text: string): ChatStreamEvent | null => {
      if (!text) return null;
      shown += text.length;
      return { type: "text", delta: text };
    };

    for await (const [mode, chunk] of graphStream) {
      if (mode === "messages") {
        const [message, metadata] = chunk as [unknown, { langgraph_node?: string }];
        // Only the reply's own words: skip the scope guard's classifier output and tool results.
        // `.text` leaves out thinking blocks.
        if (REPLY_NODES.has(metadata?.langgraph_node ?? "") && AIMessageChunk.isInstance(message)) held += clean(message.text);
      } else if (mode === "custom") {
        const payload = chunk as GraphStreamPayload;
        if (payload?.type === "status" || payload?.type === "action") yield payload;
        else if (payload?.type === "denied") {
          denied = true;
          yield payload;
        } else if (payload?.type === "review") {
          const event = release(payload.keep ? held : (payload.replacement ?? ""));
          held = "";
          if (event) yield event;
        }
      }
    }
    // Text no verdict covered (a model call ended without the guard running) is shown as is.
    const rest = release(held);
    if (rest) yield rest;

    // Nothing to show, e.g. the turn hit the call limits while still looking things up.
    if (shown === 0 && !denied) yield { type: "text", delta: "Sorry, I couldn't finish that. Could you try asking another way?" };
  } catch (err) {
    if (!signal?.aborted) {
      const info = describeProviderError(err);
      // Provider refusals get one clear line; anything else gets the full error for debugging.
      if (info.kind === "other") console.error("[agent] error:", err);
      else console.error(`[agent] ${info.logLine}`);
      yield { type: "error", message: USER_MESSAGES[info.kind] };
    }
  } finally {
    yield { type: "done" };
  }
}
