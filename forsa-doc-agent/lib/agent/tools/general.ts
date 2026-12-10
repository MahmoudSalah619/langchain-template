/**
 * General tools any agent can use: document search (RAG), exact arithmetic and the current time.
 */
import { HumanMessage, tool, type BaseMessage } from "langchain";
import { z } from "zod";
import { retrieve } from "@/lib/rag/forsa-retrieval";
import { AGENT } from "../identity";
import { LOOKUP, result, safely, status, type Runtime } from "./shared";

/** The customer's latest message as written, for the keyword graph. Reply-guard corrections aren't the customer's. */
function latestCustomerMessage(runtime: Runtime): string {
  const messages = ((runtime.state as { messages?: BaseMessage[] } | undefined)?.messages ?? []);
  return messages.findLast((m) => HumanMessage.isInstance(m) && !m.text.startsWith("[Automatic check"))?.text ?? "";
}

export const searchDocsTool = tool(
  async ({ query }, runtime: Runtime) =>
    safely(async () => {
      status(runtime, "Searching the documents…");
      const { passages } = await retrieve(query, latestCustomerMessage(runtime));
      return result({
        passages: passages.map(({ title, section, text, via }) => ({ title, section, text, via })),
        ...(passages.length ? {} : { message: "Nothing in the documents matches. Say you don't know." }),
      });
    }),
  {
    name: "search_docs",
    // Describe what's in YOUR knowledge/ folder here, so the model knows when to search.
    description:
      `Search ${AGENT.owner}'s documents for facts, policies and how-tos. Use it for any factual question in scope ` +
      "instead of answering from memory. Passages may be only loosely related: use the ones that answer the question and ignore the rest.",
    schema: z.object({
      query: z
        .string()
        .min(1)
        .describe(
          "What you need to know, as a short question in English or Arabic script. Never search in Franco-Arabic: " +
            'rewrite it first ("a5er ma3ad adfa3 el2est" → "آخر موعد لسداد القسط"), since the documents don\'t match it.',
        ),
    }),
    metadata: LOOKUP,
  },
);

export const calculate = tool(
  async ({ operation, a, b }) => {
    const value = {
      add: a + b,
      subtract: a - b,
      multiply: a * b,
      divide: b === 0 ? NaN : a / b,
      percent_of: (a / 100) * b,
      percent_change: a === 0 ? NaN : ((b - a) / a) * 100,
    }[operation];
    if (!Number.isFinite(value)) return result({ error: "Not a valid calculation (division by zero?)" });
    return result({ operation, a, b, result: Math.round(value * 10_000) / 10_000 });
  },
  {
    name: "calculate",
    description:
      "Exact arithmetic: totals, differences, ratios, percentages. percent_of = a% of b. " +
      "percent_change = change from a to b, in %. Use instead of doing math in your head.",
    schema: z.object({
      operation: z.enum(["add", "subtract", "multiply", "divide", "percent_of", "percent_change"]),
      a: z.number(),
      b: z.number(),
    }),
  },
);

export const getCurrentTime = tool(
  async () =>
    result({
      now: new Date().toLocaleString("en-US", { timeZone: AGENT.timeZone, dateStyle: "full", timeStyle: "short" }),
      timeZone: AGENT.timeZone,
    }),
  {
    name: "get_current_time",
    description: "The current date and time. Use for questions about today, deadlines or how long ago something was.",
    schema: z.object({}),
  },
);

export const generalTools = [searchDocsTool, calculate, getCurrentTime];
