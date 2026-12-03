import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chunkMarkdown, loadChunks } from "../lib/rag/documents";
import { cosine, keywordRank } from "../lib/rag/search";
import { SKILLS } from "../lib/agent/skills";
import { tools } from "../lib/agent/tools";

describe("chunkMarkdown", () => {
  it("makes one chunk per ## section and keeps the title", async () => {
    const chunks = await chunkMarkdown("a.md", "# Title\n\nIntro.\n\n## One\n\nFirst.\n\n## Two\n\nSecond.");
    assert.deepEqual(
      chunks.map((c) => [c.title, c.section, c.text]),
      [
        ["Title", "", "Intro."],
        ["Title", "One", "First."],
        ["Title", "Two", "Second."],
      ],
    );
  });
});

describe("search helpers", () => {
  it("cosine is 1 for the same direction", () => assert.equal(cosine([1, 2], [2, 4]).toFixed(6), "1.000000"));

  it("keywordRank prefers chunks with the query's words", async () => {
    const chunks = await chunkMarkdown("a.md", "# Doc\n\n## Guards\n\nThe scope guard refuses.\n\n## Tools\n\nTools fetch data.");
    const [best] = keywordRank("what does the scope guard do", chunks).sort((a, b) => b.score - a.score);
    assert.equal(best.chunk.section, "Guards");
  });
});

describe("project content", () => {
  it("loads the knowledge documents", async () => assert.ok((await loadChunks()).length > 0));
  it("loads every skill", () => assert.ok(SKILLS.length > 0));
  it("gives every tool a description", () => {
    for (const t of tools) assert.ok(t.description.length > 20, t.name);
  });
});
