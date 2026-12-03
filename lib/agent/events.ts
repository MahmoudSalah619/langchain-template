/**
 * Things a tool asks the browser to do. The chat page applies only these (components/chat/use-chat.ts),
 * so the model can never make the page do anything outside this list. Add a variant here and a case there.
 */
export type ClientAction =
  | { type: "set_theme"; theme: "light" | "dark" }
  | { type: "navigate"; path: string };

/** One line of the newline-delimited JSON stream from POST /api/chat. */
export type ChatStreamEvent =
  | { type: "text"; delta: string }
  | { type: "status"; label: string }
  | { type: "action"; action: ClientAction }
  | { type: "denied"; text: string }
  | { type: "error"; message: string }
  | { type: "done" };

/** What a tool or graph node writes through `runtime.writer`. */
export type ToolStreamPayload =
  | { type: "status"; label: string }
  | { type: "action"; action: ClientAction }
  /** From the reply guard, after each model call: show that call's held-back text, or drop it (optionally showing `replacement`). */
  | { type: "review"; keep: boolean; replacement?: string };

/** What graph nodes write to the `custom` stream: tool and guard payloads plus the scope guard's refusal. */
export type GraphStreamPayload = ToolStreamPayload | { type: "denied"; text: string };
