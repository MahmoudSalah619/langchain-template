import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseInline, parseMarkdown } from "../components/chat/markdown";

describe("parseInline links", () => {
  it("keeps same-site and https links, drops others", () => {
    const [internal] = parseInline("[home](/)");
    const [external] = parseInline("[docs](https://example.com)");
    const [script] = parseInline("[x](javascript:alert(1))");
    assert.deepEqual([internal.type === "link" && internal.href, internal.type === "link" && internal.external], ["/", false]);
    assert.deepEqual([external.type === "link" && external.href, external.type === "link" && external.external], ["https://example.com", true]);
    assert.notEqual(script.type === "link" && script.href, "javascript:alert(1)");
  });
});

describe("parseMarkdown", () => {
  it("parses fenced code without reading Markdown inside it", () => {
    const blocks = parseMarkdown("Run this:\n\n```bash\nnpm run dev\n# not a heading\n```\n\nDone.");
    assert.deepEqual(blocks.map((b) => b.type), ["p", "code", "p"]);
    const code = blocks[1];
    assert.ok(code.type === "code");
    assert.equal(code.lang, "bash");
    assert.equal(code.text, "npm run dev\n# not a heading");
  });

  it("shows an unclosed code block while it streams", () => {
    const blocks = parseMarkdown("```ts\nconst a = 1;");
    assert.equal(blocks[0].type, "code");
  });

  it("parses lists and tables", () => {
    const blocks = parseMarkdown("- one\n- two\n\n| a | b |\n| --- | --- |\n| 1 | 2 |");
    assert.deepEqual(blocks.map((b) => b.type), ["list", "table"]);
  });
});
