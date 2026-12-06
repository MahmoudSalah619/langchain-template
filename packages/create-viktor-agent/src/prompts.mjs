// Minimal terminal prompts on node:readline, so the CLI has no dependencies.

import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";

const bold = (s) => (stdout.isTTY ? `\x1b[1m${s}\x1b[22m` : s);
const dim = (s) => (stdout.isTTY ? `\x1b[2m${s}\x1b[22m` : s);
const red = (s) => (stdout.isTTY ? `\x1b[31m${s}\x1b[39m` : s);

export class Prompter {
  constructor() {
    this.rl = createInterface({ input: stdin, output: stdout, terminal: false });
    // Buffers lines, so answers typed ahead or pasted together aren't lost (rl.question drops them).
    this.lines = this.rl[Symbol.asyncIterator]();
  }

  /** One line of input. Ctrl+D (end of input) cancels. */
  async ask(prompt) {
    stdout.write(prompt);
    const { value, done } = await this.lines.next();
    if (done) {
      stdout.write("\nCancelled.\n");
      process.exit(130);
    }
    return value;
  }

  heading(title) {
    stdout.write(`\n${bold(title)}\n`);
  }

  /** Ask for text. Enter keeps the default. Asks again until `check` returns nothing. */
  async text(question, fallback = "", check = () => undefined) {
    for (;;) {
      const answer = (await this.ask(`  ${question} ${fallback ? dim(`(${fallback}) `) : ""}`)).trim() || String(fallback);
      const err = check(answer);
      if (!err) return answer;
      stdout.write(`  ${red(err)}\n`);
    }
  }

  /** Pick one of `options` ({ value, label }) by number or value. */
  async choose(question, options, fallback) {
    stdout.write(`  ${question}\n`);
    options.forEach((o, i) => stdout.write(`    ${i + 1}. ${o.label}${o.value === fallback ? dim(" (default)") : ""}\n`));
    for (;;) {
      const answer = (await this.ask(`  ${dim("Choice:")} `)).trim().toLowerCase();
      if (!answer) return fallback;
      const byNumber = options[Number(answer) - 1];
      const found = byNumber ?? options.find((o) => o.value === answer);
      if (found) return found.value;
      stdout.write(`  ${red(`Enter 1-${options.length}.`)}\n`);
    }
  }

  async confirm(question, fallback = true) {
    for (;;) {
      const answer = (await this.ask(`  ${question} ${dim(fallback ? "(Y/n) " : "(y/N) ")}`)).trim().toLowerCase();
      if (!answer) return fallback;
      if (["y", "yes"].includes(answer)) return true;
      if (["n", "no"].includes(answer)) return false;
      stdout.write(`  ${red("Answer y or n.")}\n`);
    }
  }

  /** Lines until an empty one. Returns them as an array (empty when the first line is empty). */
  async lines_(prompt) {
    const out = [];
    for (;;) {
      const line = (await this.ask(out.length ? "  > " : prompt)).trim();
      if (!line) return out;
      out.push(line);
    }
  }

  /** A list, one item per line. Enter on the first line keeps `fallback`. */
  async list(question, fallback = [], check = () => undefined) {
    stdout.write(`  ${question}\n`);
    if (fallback.length) {
      fallback.forEach((x) => stdout.write(`    ${dim("-")} ${x}\n`));
      stdout.write(`  ${dim("Enter keeps these. Or type new ones, one per line, then an empty line.")}\n`);
    } else stdout.write(`  ${dim("One per line, then an empty line.")}\n`);
    for (;;) {
      const items = await this.lines_("  > ");
      const answer = items.length ? items : fallback;
      const err = check(answer);
      if (!err) return answer;
      stdout.write(`  ${red(err)}\n`);
    }
  }

  /** Free text over several lines, ended by an empty line. */
  async paragraph(question, hint) {
    stdout.write(`  ${question}\n`);
    if (hint) stdout.write(`  ${dim(hint)}\n`);
    for (;;) {
      const lines = await this.lines_("  > ");
      if (lines.length) return lines.join("\n");
      stdout.write(`  ${red("Write at least one line.")}\n`);
    }
  }

  /** Text that isn't echoed (an API key). Echo is turned off through stty where available. */
  async secret(question) {
    const hide = stdin.isTTY && process.platform !== "win32";
    const stty = (arg) => hide && spawnSync("stty", [arg], { stdio: ["inherit", "ignore", "ignore"] });
    stty("-echo");
    try {
      return (await this.ask(`  ${question} `)).trim();
    } finally {
      stty("echo");
      if (hide) stdout.write("\n");
    }
  }

  close() {
    this.rl.close();
  }
}
