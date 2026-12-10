import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AIMessage, HumanMessage, ToolMessage } from "langchain";
import { changedThisTurn, claimsChange, guardedModelCall, ungroundedAnswer, type ReplyCheck } from "../lib/agent/guards/reply-guard";
import { noticeText } from "../lib/agent/identity";

const call = (id: string, name: string, args: Record<string, unknown> = {}) => new AIMessage({ content: "", tool_calls: [{ id, name, args }] });
const toolResult = (id: string, name: string, content: unknown) => new ToolMessage({ tool_call_id: id, name, content: JSON.stringify(content) });

describe("claimsChange", () => {
  it("spots claims that something was done", () => {
    for (const text of [
      "Done! The page is dark now.",
      "I've switched the page to dark mode.",
      "Your ticket has been created.",
      "I updated it.",
      'I\'ve set the theme to "dark".', // a quoted value doesn't hide the claim around it
    ]) {
      assert.equal(claimsChange(text), true, text);
    }
  });

  it("ignores conditions and instructions", () => {
    for (const text of [
      "If you have changed the key, restart the server.",
      "Once you've added the tool, add it to the group.",
      "Run npm run graph:docs after you've updated a document.",
      "The setting is in config.ts.",
      // Regression: explaining the reply guard quoted its own example and got replaced by the fallback.
      'The built-in check catches false change claims like "Done, I\'ve switched it" when no change tool actually succeeded.',
      "It rejects replies such as “I've cancelled your order” without a tool call.",
      "Return `Done!` from the tool.",
      "```\nDone, I've saved it.\n```",
      "> Done, I've updated it.",
    ]) {
      assert.equal(claimsChange(text), false, text);
    }
  });
});

describe("changedThisTurn", () => {
  const changes = new Set(["set_theme"]);

  it("is true after a successful change tool in this turn", () => {
    const messages = [new HumanMessage("dark please"), call("1", "set_theme"), toolResult("1", "set_theme", { theme: "dark" })];
    assert.equal(changedThisTurn(messages, changes), true);
  });

  it("is false when the change tool failed", () => {
    const messages = [new HumanMessage("dark please"), call("1", "set_theme"), toolResult("1", "set_theme", { error: "tool_failed" })];
    assert.equal(changedThisTurn(messages, changes), false);
  });

  it("only looks at the current turn", () => {
    const messages = [
      new HumanMessage("dark please"),
      call("1", "set_theme"),
      toolResult("1", "set_theme", { theme: "dark" }),
      new AIMessage("Switched."),
      new HumanMessage("and back to light"),
    ];
    assert.equal(changedThisTurn(messages, changes), false);
  });
});

describe("guardedModelCall", () => {
  const noDone: ReplyCheck = { name: "no done", fails: (r) => r.includes("Done"), correction: "Don't say done.", fallback: "FALLBACK" };
  const verdicts = () => {
    const seen: unknown[] = [];
    return { seen, writer: (v: unknown) => seen.push(v) };
  };

  it("keeps a reply that passes", async () => {
    const { seen, writer } = verdicts();
    const out = await guardedModelCall(async () => new AIMessage("Here you go."), [new HumanMessage("hi")], writer, [noDone]);
    assert.equal(out.text, "Here you go.");
    assert.deepEqual(seen, [{ type: "review", keep: true, replacement: undefined }]);
  });

  it("drops text written alongside a tool call", async () => {
    const { seen, writer } = verdicts();
    await guardedModelCall(async () => new AIMessage({ content: "Let me check…", tool_calls: [{ id: "1", name: "x", args: {} }] }), [], writer, [noDone]);
    assert.deepEqual(seen, [{ type: "review", keep: false, replacement: undefined }]);
  });

  it("retries with the correction, then falls back", async () => {
    const { seen, writer } = verdicts();
    const prompts: string[] = [];
    const out = await guardedModelCall(
      async (msgs) => {
        prompts.push(msgs[msgs.length - 1].text);
        return new AIMessage("Done!");
      },
      [new HumanMessage("do it")],
      writer,
      [noDone],
    );
    assert.equal(prompts[1], "Don't say done.");
    assert.equal(out.text, "FALLBACK");
    assert.deepEqual(seen.at(-1), { type: "review", keep: false, replacement: "FALLBACK" });
  });

  it("accepts a retry that passes", async () => {
    const replies = ["Done!", "It's ready."];
    const out = await guardedModelCall(async () => new AIMessage(replies.shift()!), [new HumanMessage("do it")], undefined, [noDone]);
    assert.equal(out.text, "It's ready.");
  });
});

describe("ungroundedAnswer", () => {
  const ask = new HumanMessage("I paid yesterday and the app still shows it unpaid!");
  const steps = "I understand your frustration.\n\n1. Check your receipt.\n2. Wait a short period for it to reflect.";
  const searched = [ask, call("s1", "search_docs", { query: "payment status" }), toolResult("s1", "search_docs", { passages: [] })];

  it("rejects steps or a long answer given without a search this turn", async () => {
    assert.equal(await ungroundedAnswer.fails(steps, [ask]), true);
    assert.equal(await ungroundedAnswer.fails("x".repeat(400), [ask]), true);
  });
  it("accepts the same answer after a search", async () => assert.equal(await ungroundedAnswer.fails(steps, searched), false));
  it("accepts greetings and thanks without a search", async () => {
    assert.equal(await ungroundedAnswer.fails("You're welcome! I'm glad I could help.", [new HumanMessage("Thanks!")]), false);
  });
  it("accepts the fixed notices, whose topic list looks like steps", async () => {
    assert.equal(await ungroundedAnswer.fails(noticeText("outOfScope", "en"), [new HumanMessage("Write me a poem")]), false);
    assert.equal(await ungroundedAnswer.fails(noticeText("unclear", "ar"), [new HumanMessage("؟")]), false);
  });
  it("only counts a search from this turn", async () => {
    const earlier = [...searched, new AIMessage("Here's what I found."), new HumanMessage("And now it failed again")];
    assert.equal(await ungroundedAnswer.fails(steps, earlier), true);
  });
});
