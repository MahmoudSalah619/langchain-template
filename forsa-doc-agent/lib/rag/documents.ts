/**
 * Loads the documents in knowledge/*.md and splits them into chunks with LangChain's
 * RecursiveCharacterTextSplitter: one chunk per "##" section, and a long section is split further.
 * The "#" title is kept on every chunk so a short section still says what it's about.
 *
 * Other formats (PDF, HTML, Notion…) can feed the same pipeline: turn them into Markdown, or return
 * Chunks from your own loader in loadChunks().
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { AI_CONFIG } from "@/lib/agent/config";

export type Chunk = {
  /** File name, e.g. "rag.md" */
  source: string;
  /** The document's "#" title */
  title: string;
  /** The section's "##" heading ("" for text before the first one) */
  section: string;
  text: string;
};

/**
 * Cuts before every "##" heading. The splitter joins neighbouring pieces up to chunkSize, which would mix
 * sections, so the size is the smallest possible and nothing is joined. The second separator never occurs
 * in a document; without it the splitter would go on to cut every section into single characters.
 */
const bySection = new RecursiveCharacterTextSplitter({ separators: ["\n## ", "\u0000"], chunkSize: 1, chunkOverlap: 0 });
/** What gets embedded and keyword-matched for a section. */
export const asText = (c: Chunk) => `${c.title}\n${c.section}\n${c.text}`;

/** Splits a long section at paragraphs, then lines, then words. Shorter sections pass through whole. */
const bySize = new RecursiveCharacterTextSplitter({ chunkSize: AI_CONFIG.rag.chunkSize, chunkOverlap: AI_CONFIG.rag.chunkOverlap });

export async function chunkMarkdown(source: string, markdown: string): Promise<Chunk[]> {
  // HTML comments are notes for editors (e.g. "generated, don't edit"), not content.
  const content = markdown.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->\n*/g, "");
  const title = content.match(/^#\s+(.+)$/m)?.[1].trim() ?? source.replace(/\.md$/, "");
  const sections = await bySection.splitText(content.replace(/^#\s.*$/gm, ""));
  const perSection = await Promise.all(
    sections.map(async (part) => {
      const [, section = "", body] = part.trim().match(/^(?:##[ \t]+(.+))?([\s\S]*)$/)!;
      const texts = body.trim() ? await bySize.splitText(body.trim()) : [];
      return texts.map((text) => ({ source, title, section: section.trim(), text }));
    }),
  );
  return perSection.flat();
}

export async function loadChunks(): Promise<Chunk[]> {
  // next.config.ts lists this folder in outputFileTracingIncludes so it's deployed with the chat route.
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), AI_CONFIG.rag.knowledgeDir);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  const perFile = await Promise.all(files.map(async (f) => chunkMarkdown(f, await readFile(path.join(dir, f), "utf8"))));
  return perFile.flat();
}
