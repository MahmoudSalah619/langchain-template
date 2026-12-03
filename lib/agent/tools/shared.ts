import type { ToolRuntime } from "@langchain/core/tools";
import type { ChatContext } from "../context";
import type { ClientAction, ToolStreamPayload } from "../events";

export type Runtime = ToolRuntime<unknown, ChatContext>;

/**
 * What a tool does, declared in its metadata (`metadata: LOOKUP` or `metadata: CHANGE`). The guards read it:
 * - lookup: reads data that doesn't change within a turn. The loop guard skips an identical repeat.
 * - change: changes something (a record, the page). The reply guard checks that a reply claiming a change
 *   follows a successful call to one of these.
 * Tools with neither (a calculator, the clock) aren't touched by either guard.
 */
export type ToolKind = "lookup" | "change";
export const LOOKUP = { kind: "lookup" } as const satisfies Record<string, unknown>;
export const CHANGE = { kind: "change" } as const satisfies Record<string, unknown>;

export const kindOf = (t: { metadata?: Record<string, unknown> }): ToolKind | undefined =>
  t.metadata?.kind === "lookup" || t.metadata?.kind === "change" ? t.metadata.kind : undefined;

/** Tool results go back to the model as compact JSON. */
export const result = (data: unknown) => JSON.stringify(data);

/** Show a short progress line in the chat while a tool runs. */
export function status(runtime: Runtime, label: string) {
  runtime.writer?.({ type: "status", label } satisfies ToolStreamPayload);
}

/** Ask the browser to do something (see ClientAction for the allow-list). */
export function clientAction(runtime: Runtime, action: ClientAction) {
  runtime.writer?.({ type: "action", action } satisfies ToolStreamPayload);
}

/** Throw from a tool when it needs a signed-in user and there isn't one. */
export class NotSignedInError extends Error {}

/** Throw from a tool for a failure the model should explain to the user; `message` is shown to the model as is. */
export class ToolFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Wrap a tool body so failures become a readable result instead of crashing the turn. */
export async function safely(fn: () => Promise<string>): Promise<string> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof NotSignedInError) {
      return result({ error: "not_signed_in", message: "The user isn't signed in. Ask them to sign in, then try again." });
    }
    if (err instanceof ToolFailure) return result({ error: err.code, message: err.message });
    console.error("[agent] tool failed:", err);
    return result({ error: "tool_failed", message: err instanceof Error ? err.message : "Unknown error" });
  }
}

/**
 * Call your own HTTP API from a tool. The base URL comes from API_BASE_URL and the user's token from the
 * server-side context, never from the model. Pass `auth: true` for endpoints that need a signed-in user.
 *
 *   const orders = await api<Order[]>(runtime, "/orders/mine", { auth: true });
 */
export async function api<T>(runtime: Runtime, path: string, { auth = false, ...init }: RequestInit & { auth?: boolean } = {}): Promise<T> {
  const base = process.env.API_BASE_URL;
  if (!base) throw new ToolFailure("not_configured", "This tool's API isn't configured (API_BASE_URL).");
  const token = runtime.context?.token;
  if (auth && !token) throw new NotSignedInError();

  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(auth && token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
    cache: "no-store",
    signal: init.signal ?? AbortSignal.timeout(10_000),
  });
  if (res.status === 401 && auth) throw new NotSignedInError();
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ToolFailure("api_error", body?.message ?? `API error ${res.status}`);
  }
  return res.json() as Promise<T>;
}
