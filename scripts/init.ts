/**
 * Turn a fresh copy of the template into your agent: names it, sets its purpose, and optionally moves
 * the template's own documents out of knowledge/ (to docs/template-guide/, so you keep them as a reference).
 * Run once, right after copying the template.
 *
 *   npm run init
 *
 * It only rewrites a few known lines (listed below), so it's safe to re-run. Review the diff afterwards.
 */
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const root = process.cwd();
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const write = (f: string, s: string) => writeFileSync(path.join(root, f), s);
const quote = (s: string) => JSON.stringify(s);

/** Replace one line matched by `pattern`, failing loudly if the file no longer has it. */
function replaceLine(file: string, pattern: RegExp, replacement: string) {
  const before = read(file);
  if (!pattern.test(before)) throw new Error(`${file}: couldn't find ${pattern}. Edit it by hand.`);
  write(file, before.replace(pattern, replacement));
}

async function main() {
  // Reads the line stream rather than rl.question(), so piped answers (printf '…' | npm run init) work too.
  const rl = createInterface({ input: process.stdin });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string, fallback: string) => {
    process.stdout.write(`${q} (${fallback}): `);
    const next = await lines.next();
    if (!process.stdin.isTTY) process.stdout.write("\n");
    return (next.done ? "" : next.value).trim() || fallback;
  };

  const name = await ask("Assistant name", "Atlas");
  const owner = await ask("What it belongs to (product, company or app)", "My App");
  const purpose = await ask(
    `Purpose, completing "You are ${name}, the assistant that …"`,
    `helps ${owner}'s users with questions about ${owner}`,
  );
  const slug = await ask("Package name", owner.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "my-agent");
  const clearDocs = /^y/i.test(await ask("Move the template's own documents out of knowledge/ (to docs/template-guide/)? y/n", "y"));
  rl.close();

  const identity = "lib/agent/identity.ts";
  replaceLine(identity, /^  name: .*,$/m, `  name: ${quote(name)},`);
  replaceLine(identity, /^  owner: .*,$/m, `  owner: ${quote(owner)},`);
  replaceLine(identity, /^  purpose: .*,$/m, `  purpose: ${quote(purpose)},`);
  replaceLine(identity, /^  greeting: .*,$/m, `  greeting: ${quote(`Hi, I'm ${name}. How can I help?`)},`);

  replaceLine("lib/agent/config.ts", /^  siteName: .*,$/m, `  siteName: ${quote(owner)},`);

  const pkg = JSON.parse(read("package.json"));
  pkg.name = slug;
  write("package.json", JSON.stringify(pkg, null, 2) + "\n");

  replaceLine("docker-compose.yml", /^name: .*$/m, `name: ${slug}`);
  write("docker-compose.yml", read("docker-compose.yml").replace(/container_name: [\w-]+?-(memgraph(?:-lab)?)$/gm, `container_name: ${slug}-$1`));

  if (clearDocs) {
    const dir = path.join(root, "knowledge");
    const guide = path.join(root, "docs/template-guide");
    mkdirSync(guide, { recursive: true });
    for (const f of readdirSync(dir)) if (f.endsWith(".md")) renameSync(path.join(dir, f), path.join(guide, f));
    write(
      "knowledge/about.md",
      `# About ${owner}\n\n## What ${owner} is\n\nReplace this with what ${owner} is and who it's for.\n\n` +
        `## Getting help\n\nReplace this with how users get help from a person.\n`,
    );
  }

  console.log(`
Done. ${name} is set up. Next:
  1. Edit lib/agent/identity.ts: inScope, outOfScope, personality, suggestions.
  2. ${clearDocs ? "Write your documents in knowledge/ (one topic per file, ## sections)." : "Replace the documents in knowledge/ with yours."}
  3. Add your tools in lib/agent/tools/ and skills in lib/agent/skills/.
  4. Update evals/cases.ts, then: npm run dev, npm run chat, npm run eval.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
