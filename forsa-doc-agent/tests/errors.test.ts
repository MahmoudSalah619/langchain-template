import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeProviderError } from "../lib/agent/errors";

/** Shaped like @langchain/openrouter's OpenRouterError. */
const providerError = (message: string, statusCode?: number, metadata?: Record<string, unknown>, headers?: Record<string, string>) =>
  Object.assign(new Error(message), { statusCode, metadata, headers });

describe("describeProviderError", () => {
  it("recognises OpenRouter's in-flight credit refusal and its wait", () => {
    // The error seen in a real eval run on an account with no credit.
    const err = providerError(
      "This request would exceed your available credits given your current in-flight requests.",
      undefined,
      { reason: "in_flight_budget_exhausted", headers: { "Retry-After": "120" } },
    );
    const info = describeProviderError(err);
    assert.equal(info.kind, "credits");
    assert.equal(info.retryAfter, 120);
  });

  it("classifies by HTTP status", () => {
    assert.equal(describeProviderError(providerError("Payment required", 402)).kind, "credits");
    assert.equal(describeProviderError(providerError("Slow down", 429, undefined, { "retry-after": "5" })).retryAfter, 5);
    assert.equal(describeProviderError(providerError("Bad key", 401)).kind, "auth");
    assert.equal(describeProviderError(providerError("Upstream down", 503)).kind, "unavailable");
  });

  it("reads `status` (OpenAI, Anthropic) and wrapped causes", () => {
    assert.equal(describeProviderError(Object.assign(new Error("x"), { status: 429 })).kind, "rate_limit");
    assert.equal(describeProviderError(new Error("graph failed", { cause: providerError("no", 402) })).kind, "credits");
  });

  it("leaves other errors alone", () => {
    assert.equal(describeProviderError(new TypeError("undefined is not a function")).kind, "other");
  });
});
