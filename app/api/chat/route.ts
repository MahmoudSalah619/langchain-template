import { z } from "zod";
import { authenticate } from "@/lib/agent/auth";
import { AI_CONFIG, isAiConfigured, missingConfigMessage } from "@/lib/agent/config";
import { clientStateSchema, type ChatContext } from "@/lib/agent/context";
import { LIMIT_REACHED_TEXT } from "@/lib/agent/limits";
import { rateLimited } from "@/lib/agent/rate-limit";
import { streamTurn } from "@/lib/agent/run";

/**
 * POST /api/chat  { messages, clientState }
 * Pipeline: validate → rate-limit → authenticate → the agent graph, streamed as NDJSON (ChatStreamEvent per line).
 */

// A turn can make several model and tool calls. Raise this if your platform cuts long turns off.
export const maxDuration = 60;

const requestSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1) }))
    .min(1)
    .max(AI_CONFIG.maxHistoryMessages),
  clientState: clientStateSchema,
});

const json = (body: object, status: number) => Response.json(body, { status });

export async function POST(req: Request) {
  if (!isAiConfigured()) {
    console.warn(`[agent] ${missingConfigMessage()}`);
    return json({ error: "The assistant isn't available right now. Please try again later." }, 503);
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(ip)) return json({ error: "Too many messages. Please wait a minute and try again." }, 429);

  const body = await req.json().catch(() => null);
  // The chat page stops at the limit itself; this covers old tabs and direct calls with a clear message.
  if (Array.isArray(body?.messages) && body.messages.length > AI_CONFIG.maxHistoryMessages) {
    return json({ error: LIMIT_REACHED_TEXT }, 400);
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return json({ error: "Invalid request." }, 400);
  const { messages, clientState } = parsed.data;
  const latest = messages[messages.length - 1];
  if (latest.role !== "user") return json({ error: "The last message must be from the user." }, 400);
  if (latest.content.length > AI_CONFIG.maxMessageChars) {
    return json({ error: `Please keep messages under ${AI_CONFIG.maxMessageChars} characters.` }, 400);
  }

  const context: ChatContext = { ...(await authenticate(req)), clientState };
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for await (const event of streamTurn(messages, context, req.signal)) {
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
