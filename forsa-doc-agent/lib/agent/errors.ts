/**
 * Makes sense of errors from the model provider, so the chat can tell the user something useful and the
 * eval can tell "the agent behaved wrong" apart from "the provider refused the request".
 * Works on any provider's errors: they all carry an HTTP status (statusCode or status) and usually headers.
 */
import { NOTICES } from "./identity";

export type ProviderErrorKind = "credits" | "rate_limit" | "auth" | "unavailable" | "other";

export type ProviderErrorInfo = {
  kind: ProviderErrorKind;
  /** Seconds the provider asked us to wait, if it said. */
  retryAfter?: number;
  /** One line for the server log, with what to do about it. */
  logLine: string;
};

type ErrorLike = {
  message?: string;
  status?: number;
  statusCode?: number;
  headers?: Record<string, string> | Headers;
  metadata?: Record<string, unknown>;
  cause?: unknown;
};

const header = (headers: ErrorLike["headers"], name: string) =>
  headers instanceof Headers ? headers.get(name) : (headers?.[name] ?? headers?.[name.toLowerCase()]);

/** The provider error itself, if it's wrapped (LangGraph and retries sometimes set `cause`). */
function unwrap(err: unknown): ErrorLike {
  let e = err as ErrorLike;
  for (let i = 0; i < 3 && e?.cause && !(e.status ?? e.statusCode); i++) e = e.cause as ErrorLike;
  return e ?? {};
}

export function describeProviderError(err: unknown): ProviderErrorInfo {
  const e = unwrap(err);
  const status = e.statusCode ?? e.status;
  const message = String(e.message ?? err);
  const reason = typeof e.metadata?.reason === "string" ? e.metadata.reason : "";
  const retryHeader = Number(header(e.headers, "Retry-After") ?? (e.metadata?.headers as Record<string, string> | undefined)?.["Retry-After"]);
  const retryAfter = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined;
  const text = `${reason} ${message}`.toLowerCase();

  if (status === 402 || /credit|budget|insufficient|quota|billing/.test(text)) {
    return {
      kind: "credits",
      retryAfter,
      logLine:
        `the provider refused the request for lack of credit (${reason || status || "no status"}). ` +
        "Add credit to the provider account (OpenRouter: https://openrouter.ai/settings/credits).",
    };
  }
  if (status === 429 || /rate.?limit|too many requests/.test(text)) {
    return { kind: "rate_limit", retryAfter, logLine: `the provider rate-limited the request${retryAfter ? `; retry after ${retryAfter}s` : ""}.` };
  }
  if (status === 401 || status === 403) {
    return { kind: "auth", logLine: "the provider rejected the API key. Check the key in .env.local for CHAT_PROVIDER." };
  }
  if (status !== undefined && status >= 500) {
    return { kind: "unavailable", retryAfter, logLine: `the provider is having trouble (HTTP ${status}). Set CHAT_FALLBACK_MODELS to fail over.` };
  }
  return { kind: "other", logLine: message };
}

/** "Chat unavailable" (US-CB-01 AC 13). The app shows it with a Retry button that resends the same message. */
const CHAT_UNAVAILABLE = `${NOTICES.unavailable.title.en}. ${NOTICES.unavailable.subtitle.en}`;

/** What the user sees for each kind of provider failure. */
export const USER_MESSAGES: Record<ProviderErrorKind, string> = {
  credits: CHAT_UNAVAILABLE,
  rate_limit: "The assistant is busy right now. Please wait a minute and try again.",
  auth: CHAT_UNAVAILABLE,
  unavailable: CHAT_UNAVAILABLE,
  other: CHAT_UNAVAILABLE,
};
