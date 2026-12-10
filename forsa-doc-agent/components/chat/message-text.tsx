import Link from "next/link";
import { Fragment } from "react";
import { replyScript } from "@/lib/agent/language";
import { type Inline, parseMarkdown } from "./markdown";

export type TextDir = "rtl" | "ltr";

/**
 * A message's direction, from its own letters rather than the page's language: an Arabic reply in the English UI
 * (or the other way round) must still read right to left. Mostly Arabic letters → rtl.
 */
export const directionOf = (text: string): TextDir => (replyScript(text) === "ar" ? "rtl" : "ltr");

/**
 * Renders an assistant reply from the Markdown tree in markdown.ts. Built from React elements only
 * (no HTML injection). Same-site links open in place, https links in a new tab, anything else is plain text.
 *
 * Right-to-left replies: the whole message takes its own direction (lists, bullets and tables follow it through
 * logical start/end spacing), and English runs inside Arabic (app labels like "Financial Dues", names, links) are
 * isolated so they don't reorder the Arabic around them. Styles for [dir="rtl"] messages are in globals.css.
 */
export function MessageText({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  const dir = directionOf(text);
  const inline = (nodes: Inline[]) => <Inlines nodes={nodes} onNavigate={onNavigate} dir={dir} />;

  return (
    <div dir={dir} className="message-text space-y-2">
      {parseMarkdown(text).map((block, i) => {
        switch (block.type) {
          case "heading":
            return (
              <p key={i} className="pt-1 font-semibold">
                {inline(block.children)}
              </p>
            );
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <List key={i} className={`space-y-1 ps-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
                {block.items.map((item, j) => (
                  <li key={j}>{inline(item)}</li>
                ))}
              </List>
            );
          }
          case "table":
            return (
              <div key={i} className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-start text-xs">
                  <thead className="bg-surface">
                    <tr>
                      {block.header.map((cell, j) => (
                        <th key={j} className="px-2 py-1.5 font-semibold">
                          {inline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {block.rows.map((row, j) => (
                      <tr key={j}>
                        {row.map((cell, k) => (
                          <td key={k} className="px-2 py-1.5 align-top">
                            {inline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "code":
            return (
              <pre key={i} dir="ltr" className="overflow-x-auto rounded-lg border border-line bg-surface px-3 py-2 text-start text-xs">
                <code>{block.text}</code>
              </pre>
            );
          default:
            return (
              <p key={i}>
                {block.lines.map((line, j) => (
                  <Fragment key={j}>
                    {j > 0 && <br />}
                    {inline(line)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}

/**
 * A run of Latin text inside right-to-left text: words, with the digits, spaces and punctuation between them
 * ("Financial Dues", "Apple Pay", "Menu → My Requests"). Brackets around it stay outside, in the Arabic flow.
 */
const LATIN_RUN = /[A-Za-z][A-Za-z0-9]*(?:[ \t&'’.,/+:→>-]+[A-Za-z0-9]+)*/g;

/** In rtl text, wraps each Latin run in <bdi> so it reads left to right as a unit and doesn't reorder the Arabic. */
function isolateLatin(text: string, dir: TextDir) {
  if (dir === "ltr" || !/[A-Za-z]/.test(text)) return text;
  const parts: (string | React.ReactElement)[] = [];
  let last = 0;
  for (const m of text.matchAll(LATIN_RUN)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<bdi key={m.index}>{m[0]}</bdi>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Inlines({ nodes, onNavigate, dir }: { nodes: Inline[]; onNavigate?: () => void; dir: TextDir }) {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return <Fragment key={i}>{isolateLatin(node.text, dir)}</Fragment>;
      case "code":
        // dir="auto" isolates it and gives it its own direction (an English label inside Arabic stays readable).
        return (
          <code key={i} dir="auto" className="rounded bg-surface px-1 py-0.5 text-[0.9em]">
            {node.text}
          </code>
        );
      case "bold":
        return (
          <strong key={i} className="font-semibold">
            <Inlines nodes={node.children} onNavigate={onNavigate} dir={dir} />
          </strong>
        );
      case "italic":
        return (
          <em key={i}>
            <Inlines nodes={node.children} onNavigate={onNavigate} dir={dir} />
          </em>
        );
      case "link":
        if (node.href && node.external)
          return (
            <a key={i} href={node.href} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline underline-offset-2">
              <Inlines nodes={node.children} onNavigate={onNavigate} dir={dir} />
            </a>
          );
        return node.href ? (
          <Link key={i} href={node.href} onClick={onNavigate} className="font-medium text-accent underline underline-offset-2">
            <Inlines nodes={node.children} onNavigate={onNavigate} dir={dir} />
          </Link>
        ) : (
          <span key={i}>
            <Inlines nodes={node.children} onNavigate={onNavigate} dir={dir} />
          </span>
        );
    }
  });
}
