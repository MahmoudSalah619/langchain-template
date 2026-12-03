import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AIMessage, HumanMessage, ToolMessage } from "langchain";
import { repeatedLookup } from "../lib/agent/guards/loop-guard";

const lookups = new Set(["search_docs"]);
const searched = (id: string, query: string) => [
  new AIMessage({ content: "", tool_calls: [{ id, name: "search_docs", args: { query } }] }),
  new ToolMessage({ tool_call_id: id, name: "search_docs", content: "{}" }),
];

describe("repeatedLookup", () => {
  it("skips an identical lookup already answered this turn", () => {
    const messages = [new HumanMessage("q"), ...searched("1", "rag")];
    const note = repeatedLookup({ id: "2", name: "search_docs", args: { query: "rag" } }, messages, lookups);
    assert.ok(note);
    assert.equal(note.tool_call_id, "2");
  });

  it("runs a lookup with different arguments", () => {
    const messages = [new HumanMessage("q"), ...searched("1", "rag")];
    assert.equal(repeatedLookup({ id: "2", name: "search_docs", args: { query: "guards" } }, messages, lookups), null);
  });

  it("runs a repeat from an earlier turn", () => {
    const messages = [new HumanMessage("q"), ...searched("1", "rag"), new AIMessage("answer"), new HumanMessage("again")];
    assert.equal(repeatedLookup({ id: "2", name: "search_docs", args: { query: "rag" } }, messages, lookups), null);
  });

  it("never skips tools that aren't lookups", () => {
    const messages = [new HumanMessage("q"), ...searched("1", "rag")];
    assert.equal(repeatedLookup({ id: "2", name: "set_theme", args: {} }, messages, lookups), null);
  });
});
