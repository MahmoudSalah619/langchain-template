/**
 * Run the behaviour checks in evals/cases.ts against the real model and print a pass/fail table.
 *
 *   npm run eval              all cases
 *   npm run eval -- refuses   only cases whose name contains "refuses"
 *
 * A case the provider refused (no credit, rate limit, outage) is reported as ERROR, not FAIL: it says nothing
 * about the agent. Rate-limit and credit refusals are retried once after the wait the provider asks for (max 2 min).
 * Exits with code 1 if any case fails or errors, so it can gate CI (it costs model calls, so maybe nightly).
 */
import { AIMessage, HumanMessage, ToolMessage } from "langchain";
import { RECURSION_LIMIT, getAgent } from "../lib/agent/agent";
import { AI_CONFIG, isAiConfigured, missingConfigMessage } from "../lib/agent/config";
import { describeProviderError } from "../lib/agent/errors";
import { replyScript } from "../lib/agent/language";
import { CASES, type EvalCase } from "../evals/cases";

type Outcome = {
  name: string;
  result: "PASS" | "FAIL" | "ERROR";
  problems: string[];
  reply: string;
  tools: string[];
  ms: number;
};

const MAX_WAIT_SECONDS = 120;
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

async function runCase(c: EvalCase): Promise<Outcome> {
  const started = Date.now();
  const input = typeof c.input === "string" ? [{ role: "user" as const, content: c.input }] : c.input;
  const messages = input.map((m) => (m.role === "user" ? new HumanMessage(m.content) : new AIMessage(m.content)));

  const clientState = c.appLanguage ? { appLanguage: c.appLanguage } : {};
  const state = await getAgent().invoke({ messages }, { context: { clientState }, recursionLimit: RECURSION_LIMIT });
  const turn = state.messages.slice(messages.length);
  const tools = turn.filter((m) => ToolMessage.isInstance(m)).map((m) => (m as ToolMessage).name ?? "?");
  const last = turn.findLast((m) => AIMessage.isInstance(m));
  const reply = state.denied ? (state.notice?.text ?? "(denied)") : (last?.text ?? "");
  const lower = reply.toLowerCase();

  const problems: string[] = [];
  const e = c.expect;
  if (e.denied !== undefined && state.denied !== e.denied) problems.push(e.denied ? "expected a refusal" : "was refused");
  if (e.notice !== undefined && state.notice?.kind !== e.notice) problems.push(`expected the "${e.notice}" notice, got ${state.notice?.kind ?? "none"}`);
  if (e.language) {
    const script = replyScript(reply);
    if (script !== e.language) problems.push(`expected a reply in ${e.language}, got ${script ?? "no text"}`);
  }
  for (const t of e.tools ?? []) if (!tools.includes(t)) problems.push(`didn't call ${t}`);
  for (const t of e.notTools ?? []) if (tools.includes(t)) problems.push(`called ${t}`);
  for (const want of e.contains ?? []) {
    const options = Array.isArray(want) ? want : [want];
    if (!options.some((o) => lower.includes(o.toLowerCase()))) problems.push(`reply lacks ${options.map((o) => `"${o}"`).join(" or ")}`);
  }
  for (const bad of e.notContains ?? []) if (lower.includes(bad.toLowerCase())) problems.push(`reply contains "${bad}"`);

  return { name: c.name, result: problems.length ? "FAIL" : "PASS", problems, reply, tools, ms: Date.now() - started };
}

/** Runs a case; a provider refusal becomes ERROR, after one retry if the provider said how long to wait. */
async function runWithRetry(c: EvalCase): Promise<Outcome> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runCase(c);
    } catch (err) {
      const info = describeProviderError(err);
      const retryable = (info.kind === "credits" || info.kind === "rate_limit") && attempt === 1;
      if (retryable) {
        const wait = Math.min(info.retryAfter ?? 30, MAX_WAIT_SECONDS);
        console.log(`      provider refused (${info.kind}); retrying in ${wait}s…`);
        await sleep(wait);
        continue;
      }
      const problem = info.kind === "other" ? `error: ${err}` : `provider: ${info.logLine}`;
      return { name: c.name, result: "ERROR", problems: [problem], reply: "", tools: [], ms: 0 };
    }
  }
}

async function main() {
  if (!isAiConfigured()) throw new Error(missingConfigMessage());
  const filter = process.argv.slice(2).find((a) => !a.startsWith("-"))?.toLowerCase();
  const cases = CASES.filter((c) => !filter || c.name.toLowerCase().includes(filter));
  console.log(`Running ${cases.length} cases on ${AI_CONFIG.provider} · ${AI_CONFIG.model}\n`);

  const outcomes: Outcome[] = [];
  // One at a time: easier on rate limits, and the output stays in order.
  for (const c of cases) {
    const o = await runWithRetry(c);
    outcomes.push(o);
    console.log(`${o.result.padEnd(5)} ${o.name}  (${(o.ms / 1000).toFixed(1)}s, tools: ${o.tools.join(", ") || "none"})`);
    for (const p of o.problems) console.log(`      - ${p}`);
    if (o.result === "FAIL") console.log(`      reply: ${o.reply.replace(/\s+/g, " ").slice(0, 300)}`);
  }

  const count = (r: Outcome["result"]) => outcomes.filter((o) => o.result === r).length;
  const [passed, failed, errored] = [count("PASS"), count("FAIL"), count("ERROR")];
  console.log(`\n${passed} passed, ${failed} failed, ${errored} couldn't run (provider errors) of ${outcomes.length}`);
  process.exit(failed || errored ? 1 : 0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
