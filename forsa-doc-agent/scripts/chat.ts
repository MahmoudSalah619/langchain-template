/**
 * Chat with the agent in the terminal: the same graph, guards and tools as the web chat, no browser needed.
 *
 *   npm run chat
 *
 * Commands: /new starts over, /exit quits. Actions a tool sends to the page (set_theme…) are printed, not applied.
 */
import { createInterface } from "node:readline/promises";
import { AI_CONFIG, isAiConfigured, missingConfigMessage } from "../lib/agent/config";
import type { ChatContext } from "../lib/agent/context";
import { AGENT } from "../lib/agent/identity";
import { streamTurn, type ChatMessage } from "../lib/agent/run";

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

async function main() {
  if (!isAiConfigured()) throw new Error(missingConfigMessage());
  console.log(dim(`${AGENT.name} · ${AI_CONFIG.provider} · ${AI_CONFIG.model}. /new starts over, /exit quits.`));
  console.log(`\n${bold(AGENT.name)}: ${AGENT.greeting}\n`);

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let history: ChatMessage[] = [];
  const context: ChatContext = { clientState: {} };

  for (;;) {
    const input = (await rl.question(bold("You: "))).trim();
    if (!input) continue;
    if (input === "/exit") break;
    if (input === "/new") {
      history = [];
      console.log(dim("New chat.\n"));
      continue;
    }

    history.push({ role: "user", content: input });
    let reply = "";
    let started = false;
    for await (const event of streamTurn(history, context)) {
      if (event.type === "status") process.stdout.write(dim(`  ${event.label}\n`));
      else if (event.type === "action") {
        process.stdout.write(dim(`  [action] ${JSON.stringify(event.action)}\n`));
        if (event.action.type === "set_theme") context.clientState.theme = event.action.theme;
      } else if (event.type === "text" || event.type === "denied") {
        const text = event.type === "text" ? event.delta : event.text;
        if (!started) process.stdout.write(`\n${bold(AGENT.name)}: `);
        started = true;
        process.stdout.write(text);
        reply += text;
      } else if (event.type === "error") console.log(`\n[error] ${event.message}`);
    }
    process.stdout.write("\n\n");
    if (reply) history.push({ role: "assistant", content: reply });
    else history.pop(); // a failed turn isn't kept, like in the web chat
  }
  rl.close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
