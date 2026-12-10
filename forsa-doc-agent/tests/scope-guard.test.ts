import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseVerdict } from "../lib/agent/guards/scope-guard";

describe("parseVerdict", () => {
  it("reads the three verdicts", () => {
    assert.equal(parseVerdict("IN_SCOPE"), "in_scope");
    assert.equal(parseVerdict("OUT_OF_SCOPE"), "out_of_scope");
    assert.equal(parseVerdict("UNCLEAR"), "unclear");
  });
  it("doesn't read OUT_OF_SCOPE as in scope, and tolerates case and extra words", () => {
    assert.equal(parseVerdict("Verdict: out_of_scope."), "out_of_scope");
    assert.equal(parseVerdict(" unclear\n"), "unclear");
  });
  it("defaults to in scope, so the agent's own rules decide", () => assert.equal(parseVerdict(""), "in_scope"));
});
