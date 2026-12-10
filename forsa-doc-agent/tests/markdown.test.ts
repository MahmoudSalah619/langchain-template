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

describe("parseMarkdown in Arabic replies", () => {
  it("reads Arabic-Indic numbered items as one ordered list", () => {
    const blocks = parseMarkdown("يرجى اتباع الخطوات:\n\n١. افتح تطبيق فرصة.\n٢. ادخل إلى «المحفظة» (Wallet).");
    assert.equal(blocks.length, 2);
    assert.deepEqual(blocks[1].type === "list" && [blocks[1].ordered, blocks[1].items.length], [true, 2]);
  });
  it("drops a horizontal rule glued to the text", () => {
    const blocks = parseMarkdown("---أقدر تمامًا مدى إزعاج هذا الأمر.");
    assert.deepEqual(blocks, [{ type: "p", lines: [[{ type: "text", text: "أقدر تمامًا مدى إزعاج هذا الأمر." }]] }]);
  });
  it("still treats a rule on its own line as a break", () => {
    assert.equal(parseMarkdown("أولًا\n\n---\n\nثانيًا").length, 2);
  });
});
