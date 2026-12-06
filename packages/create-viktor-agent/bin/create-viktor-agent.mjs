#!/usr/bin/env node
// create-viktor-agent: copy the LangChain + LangGraph agent template into a new folder and set it up.
//
//   npm create viktor-agent@latest my-agent
//   npx create-viktor-agent my-agent --config agent.json --yes
//   npx create-viktor-agent --in-place          # set up the current folder (a copy of the template)

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { customize, defaultLists, readIdentityLists } from "../src/customize.mjs";
import { draftIdentity } from "../src/draft.mjs";
import { Prompter } from "../src/prompts.mjs";
import { API_KEY_VARS, DEFAULTS, DRAFT_MODELS, IDENTITY_FIELDS, PROVIDERS, checks, defaultPurpose, finalize, merge, slugify } from "../src/spec.mjs";
import { PACKAGE_DIR, copyTemplate, isTemplateDir, locateTemplate } from "../src/template.mjs";

const pkg = JSON.parse(readFileSync(join(PACKAGE_DIR, "package.json"), "utf8"));

const HELP = `
create-viktor-agent ${pkg.version}
Create a chat agent (LangChain + LangGraph, Next.js) set up for your product.

Usage
  npx create-viktor-agent [folder] [options]
  npx create-viktor-agent --in-place [options]   Set up the current folder instead of copying

Identity
  --name <text>              Assistant name                         (default: ${DEFAULTS.name})
  --owner <text>             What it belongs to: product, company or app
  --purpose <text>           Completes "You are <name>, the assistant that ..."
  --identity-brief <text>    Describe the agent; the chosen model drafts the whole identity from it.
                             Needs the provider's API key in the environment (not for Ollama).
                             Fields you set with flags or --config win over the draft.
  --time-zone <zone>         IANA time zone for the clock tool       (default: ${DEFAULTS.timeZone})
  --reply-language <text>    "the user's language" or e.g. "English"

Model
  --provider <name>          ${PROVIDERS.join(" | ")}         (default: ${DEFAULTS.provider})
  --model <id>               Chat model id for that provider        (default: the provider's default)

Template parts
  --docs <mode>              The template's own documents in knowledge/:
                               move   to docs/template-guide/ (default)
                               keep   in knowledge/, so the agent still answers about the template
                               remove delete them
  --no-memgraph              Leave out Memgraph (Docker); search runs in memory
  --no-demo-tool             Leave out the demo set_theme tool

Setup
  --config <file.json>       Read settings from a JSON file (see examples/agent.json)
  --pm <npm|pnpm|yarn|bun>   Package manager                        (default: the one running this)
  --no-install               Don't install dependencies
  --no-git                   Don't create a git repository
  -y, --yes                  Don't ask; use flags, the config file and defaults
  -h, --help                 Show this help
  -v, --version              Show the version
`;

function parse(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    allowNegative: true,
    options: {
      name: { type: "string" },
      owner: { type: "string" },
      purpose: { type: "string" },
      "identity-brief": { type: "string" },
      provider: { type: "string" },
      model: { type: "string" },
      "time-zone": { type: "string" },
      "reply-language": { type: "string" },
      docs: { type: "string" },
      memgraph: { type: "boolean" },
      "demo-tool": { type: "boolean" },
      config: { type: "string" },
      pm: { type: "string" },
      install: { type: "boolean" },
      git: { type: "boolean" },
      "in-place": { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  if (positionals.length > 1) throw new Error(`Expected one folder name, got: ${positionals.join(" ")}`);
  if (values["in-place"] && positionals.length) throw new Error("--in-place sets up the current folder; don't pass a folder name.");
  return { values, folder: positionals[0] };
}

/** Flags as a partial spec. Only flags that were given are set. */
function specFromFlags(v) {
  return {
    name: v.name,
    owner: v.owner,
    purpose: v.purpose,
    identityBrief: v["identity-brief"],
    provider: v.provider?.toLowerCase(),
    model: v.model,
    timeZone: v["time-zone"],
    replyLanguage: v["reply-language"],
    templateDocs: v.docs?.toLowerCase(),
    features: { memgraph: v.memgraph, demoTool: v["demo-tool"] },
  };
}

function readConfig(file) {
  try {
    return JSON.parse(readFileSync(resolve(file), "utf8"));
  } catch (err) {
    throw new Error(`Couldn't read ${file}: ${err.message}`);
  }
}

/** npm, pnpm, yarn or bun: whichever started this script, unless --pm says otherwise. */
function detectPm(flag) {
  if (flag) {
    if (!["npm", "pnpm", "yarn", "bun"].includes(flag)) throw new Error(`--pm must be npm, pnpm, yarn or bun, not "${flag}".`);
    return flag;
  }
  const agent = process.env.npm_config_user_agent ?? "";
  return ["pnpm", "yarn", "bun"].find((pm) => agent.startsWith(pm)) ?? "npm";
}

const run = (cmd, args, cwd) => spawnSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" }).status === 0;

/** Run a package script quietly; its output is only worth showing when it fails. */
function runScript(pm, script, cwd) {
  const res = spawnSync(pm, pm === "npm" ? ["run", "-s", script] : [script], { cwd, encoding: "utf8", shell: process.platform === "win32" });
  if (res.status !== 0) process.stderr.write(`${res.stdout ?? ""}${res.stderr ?? ""}`);
  return res.status === 0;
}

function initGit(dir) {
  if (spawnSync("git", ["--version"], { stdio: "ignore" }).status !== 0) return "git isn't installed; skipped creating a repository.";
  try {
    execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: dir, stdio: "ignore" });
    return "The folder is already inside a git repository; skipped git init.";
  } catch {}
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  try {
    git("init", "-q", "-b", "main");
    git("add", "-A");
  } catch {
    return "Couldn't create a git repository.";
  }
  try {
    git("commit", "-q", "-m", "Create agent from create-viktor-agent");
  } catch {
    return "Created a git repository, but couldn't commit (set git user.name and user.email first).";
  }
}

/** Set CHAT_PROVIDER and the key in .env.local (git-ignored by the template), keeping any other lines. */
function saveKey(dir, provider, key) {
  const file = join(dir, ".env.local");
  const keyVar = API_KEY_VARS[provider];
  let lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : ["# Local settings and secrets. Git-ignored; never commit this file."];
  const set = (name, value) => {
    const i = lines.findIndex((l) => l.startsWith(`${name}=`));
    if (i === -1) lines.push(`${name}=${value}`);
    else lines[i] = `${name}=${value}`;
  };
  set("CHAT_PROVIDER", provider);
  set(keyVar, key);
  lines = lines.filter((l, i) => l || i < lines.length - 1);
  writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o600 });
}

/** Fields of the identity that a config file or flag set, so a draft doesn't overwrite them. */
function explicitFields(layers) {
  const set = new Set();
  for (const layer of layers) {
    for (const key of IDENTITY_FIELDS) {
      const v = layer?.[key];
      if (Array.isArray(v) ? v.length : typeof v === "string" ? v.trim() : v !== undefined) set.add(key);
    }
  }
  return set;
}

const THEME_SCOPE = "this chat page itself, such as switching between light and dark mode";
const draftExtras = (s) => (s.features.demoTool ? [THEME_SCOPE] : []);

// ------------------------------------------------------------------------------------------------
// Questions

/** Every identity field, with the current values (or sensible ones) as defaults. */
async function writeIdentity(p, s, templateLists) {
  const keepTemplate = s.templateDocs === "keep";
  s.name = await p.text("Assistant name", s.name, checks.name);
  s.owner = await p.text("What it belongs to (product, company or app)", s.owner, checks.owner);
  s.purpose = await p.text(`Purpose: "You are ${s.name}, the assistant that …"`, s.purpose || defaultPurpose(s.owner), checks.purpose);
  const generic = defaultLists(s);
  const pick = (key) => (s[key].length ? s[key] : keepTemplate || key === "personality" ? templateLists[key] : generic[key]);
  s.inScope = await p.list("What it helps with (the first two appear in its refusal message):", pick("inScope"), checks.inScope);
  s.outOfScope = await p.list("What it refuses:", pick("outOfScope"), checks.outOfScope);
  s.personality = await p.list("How it talks, one rule per line:", pick("personality"), checks.personality);
  s.replyLanguage = await p.text('Reply language ("the user\'s language" or a language name)', s.replyLanguage, checks.replyLanguage);
  s.greeting = await p.text("Greeting", s.greeting || `Hi, I'm ${s.name}. How can I help?`, (v) => (v.trim() ? undefined : "Enter a greeting."));
  s.suggestions = await p.list("Suggested first messages on the chat page:", pick("suggestions"), checks.suggestions);
}

function showDraft(d) {
  const list = (items) => items.map((x) => `      - ${x}`).join("\n");
  console.log(`
    Name:        ${d.name}
    Owner:       ${d.owner}
    Purpose:     ${d.name} is the assistant that ${d.purpose}
    Helps with:
${list(d.inScope)}
    Refuses:
${list(d.outOfScope)}
    Personality:
${list(d.personality)}
    Language:    ${d.replyLanguage}
    Greeting:    ${d.greeting}
    Suggestions:
${list(d.suggestions)}
`);
}

/** Brief → draft → review loop. Returns false if the user switches to writing it themselves. */
async function briefIdentity(p, s, ctx) {
  const keyVar = API_KEY_VARS[s.provider];
  if (keyVar && !ctx.apiKey) {
    ctx.apiKey = process.env[keyVar] || (await p.secret(`Paste your ${keyVar} (hidden; Enter to write the identity yourself instead):`));
    if (!ctx.apiKey) return false;
    ctx.pastedKey = !process.env[keyVar];
  }
  s.identityBrief ||= await p.paragraph(
    "Describe the agent: who it's for, what it should and shouldn't help with, and how it should sound.",
    "As many lines as you like; finish with an empty line.",
  );

  let previous;
  let feedback;
  for (;;) {
    const model = s.model || DRAFT_MODELS[s.provider];
    process.stdout.write(`\n  Drafting with ${model}…\n`);
    try {
      const { draft } = await draftIdentity({ provider: s.provider, model: s.model, apiKey: ctx.apiKey, brief: s.identityBrief, extras: draftExtras(s), previous, feedback });
      previous = draft;
    } catch (err) {
      console.log(`  ${err.message}`);
      const next = await p.choose("What now?", [
        { value: "retry", label: "Try again" },
        { value: "write", label: "Write the identity myself" },
      ], "retry");
      if (next === "write") return false;
      continue;
    }
    showDraft(previous);
    const next = await p.choose("Use this identity?", [
      { value: "accept", label: "Yes" },
      { value: "revise", label: "Ask for changes" },
      { value: "edit", label: "Edit the fields myself, starting from this draft" },
    ], "accept");
    if (next === "revise") {
      feedback = await p.paragraph("What should change?", "Finish with an empty line.");
      continue;
    }
    Object.assign(s, previous);
    if (next === "edit") await writeIdentity(p, s, ctx.templateLists);
    return true;
  }
}

async function ask(p, base, ctx) {
  const s = structuredClone(base);

  p.heading("Model");
  s.provider = await p.choose(
    "Which provider?",
    [
      { value: "openrouter", label: "OpenRouter (one key, many models)" },
      { value: "openai", label: "OpenAI" },
      { value: "anthropic", label: "Anthropic (document search embeds through OpenRouter)" },
      { value: "ollama", label: "Ollama (local, no key)" },
    ],
    s.provider,
  );
  s.model = await p.text("Model id (Enter for the provider's default)", s.model, checks.model);

  p.heading("Template parts");
  s.templateDocs = await p.choose(
    "The template's own documents in knowledge/ (they teach how the template works):",
    [
      { value: "move", label: "Move them to docs/template-guide/ and start knowledge/ fresh" },
      { value: "keep", label: "Keep them, so the agent still answers questions about the template" },
      { value: "remove", label: "Delete them" },
    ],
    s.templateDocs,
  );
  s.features.memgraph = await p.confirm("Include Memgraph (vector index in Docker; search works without it)?", s.features.memgraph);
  s.features.demoTool = await p.confirm("Include the demo set_theme tool (an example of a tool that changes the page)?", s.features.demoTool);
  ctx.templateLists = readIdentityLists(ctx.templateDir, { ...s.features, templateDocs: s.templateDocs === "keep" });

  p.heading("Identity");
  const mode = await p.choose(
    "How do you want to set the agent's identity (name, scope, personality, greeting)?",
    [
      { value: "write", label: "Write it myself, field by field (each has a suggestion you can keep)" },
      { value: "brief", label: `Describe it in a few lines and let ${s.model || DRAFT_MODELS[s.provider]} draft it` },
    ],
    s.identityBrief ? "brief" : "write",
  );
  if (mode === "write" || !(await briefIdentity(p, s, ctx))) await writeIdentity(p, s, ctx.templateLists);

  let folder = ctx.folder;
  if (!ctx.inPlace) {
    p.heading("Project");
    folder ??= await p.text("Project folder", slugify(s.owner) || "my-agent", (v) => (v.trim() ? undefined : "Enter a folder name."));
  }
  if (ctx.pastedKey) ctx.saveKey = await p.confirm(`Save the key to ${ctx.inPlace ? "" : `${folder}/`}.env.local (git-ignored)?`, true);
  return { spec: s, folder };
}

// ------------------------------------------------------------------------------------------------

async function main() {
  const { values: flags, folder: folderArg } = parse(process.argv.slice(2));
  if (flags.help) return console.log(HELP);
  if (flags.version) return console.log(pkg.version);

  const inPlace = Boolean(flags["in-place"]);
  const interactive = !flags.yes && process.stdin.isTTY && process.stdout.isTTY;
  const pm = detectPm(flags.pm);
  const config = flags.config ? readConfig(flags.config) : {};
  const fromFlags = specFromFlags(flags);
  let spec = merge(DEFAULTS, config, fromFlags);
  let folder = folderArg;
  const ctx = { inPlace, folder, templateDir: inPlace ? process.cwd() : locateTemplate().root };
  if (inPlace && !isTemplateDir(ctx.templateDir)) throw new Error("This folder isn't a copy of the agent template (no lib/agent/identity.ts).");

  if (interactive) {
    const p = new Prompter();
    try {
      ({ spec, folder } = await ask(p, spec, ctx));
      if (!inPlace && flags.install === undefined) flags.install = await p.confirm(`Install dependencies with ${pm}?`, true);
    } finally {
      p.close();
    }
  } else if (spec.identityBrief) {
    // No questions: draft from the brief, and let explicitly set fields win.
    const keyVar = API_KEY_VARS[spec.provider];
    const apiKey = keyVar ? process.env[keyVar] : undefined;
    if (keyVar && !apiKey) throw new Error(`--identity-brief needs ${keyVar} in the environment to draft the identity.`);
    const explicit = explicitFields([config, fromFlags]);
    console.log(`Drafting the identity with ${spec.model || DRAFT_MODELS[spec.provider]}…`);
    const { draft } = await draftIdentity({ provider: spec.provider, model: spec.model, apiKey, brief: spec.identityBrief, extras: draftExtras(spec) });
    for (const key of IDENTITY_FIELDS) if (!explicit.has(key)) spec[key] = draft[key];
  }

  const target = inPlace ? process.cwd() : resolve(folder ?? (slugify(spec.owner) || "my-agent"));
  const final = finalize(spec, basename(target));

  if (inPlace) {
    const setUp = !JSON.parse(readFileSync(join(target, "package.json"), "utf8")).scripts?.init;
    if (setUp && !flags.yes) throw new Error("This folder is already set up (it has no init script). Pass --yes to apply the settings again.");
    console.log(`\nSetting up ${final.name} in ${target}`);
    const notes = customize(target, final, { pm });
    if (ctx.saveKey) saveKey(target, final.provider, ctx.apiKey);
    finish({ target, final, pm, notes, installed: true, keySaved: ctx.saveKey });
    return;
  }

  if (existsSync(target) && readdirSync(target).length) {
    throw new Error(`${relative(process.cwd(), target) || "."} isn't empty. Choose a new folder.`);
  }
  console.log(`\nCreating ${final.name} in ${target}`);
  const count = copyTemplate(target);
  let notes;
  try {
    notes = customize(target, final, { pm });
  } catch (err) {
    rmSync(target, { recursive: true, force: true });
    throw err;
  }
  if (ctx.saveKey) saveKey(target, final.provider, ctx.apiKey);
  console.log(`Copied ${count} files and applied your settings.`);

  const install = flags.install ?? true;
  if (install) {
    console.log(`\nInstalling dependencies with ${pm}…`);
    if (!run(pm, ["install"], target)) notes.push(`Installing failed. Run \`${pm} install\` in the project to try again.`);
    // The drawn graph lists the tools; redraw it for the chosen features. Offline, no API key needed.
    else if (!runScript(pm, "agent:graph", target)) notes.push("Couldn't redraw docs/agent-graph.md; run the agent:graph script later.");
  }
  if (flags.git ?? true) {
    const note = initGit(target);
    if (note) notes.push(note);
  }
  finish({ target, final, pm, notes, installed: install, keySaved: ctx.saveKey });
}

function finish({ target, final, pm, notes, installed, keySaved }) {
  const cd = relative(process.cwd(), target);
  const runCmd = (s) => (pm === "npm" ? `npm run ${s}` : `${pm} ${s}`);
  console.log("\nDone. Next:\n");
  if (cd) console.log(`  cd ${cd.includes(" ") ? JSON.stringify(cd) : cd}`);
  if (!installed) console.log(`  ${pm} install`);
  if (keySaved) {
    if (final.provider === "anthropic") console.log("  # add OPENROUTER_API_KEY to .env.local for document search");
  } else if (final.provider !== "ollama") console.log("  cp .env.example .env.local   # add your API key");
  console.log(`  ${runCmd("dev")}\n`);
  console.log(`Then shape ${final.name} in lib/agent/identity.ts, knowledge/, lib/agent/tools/ and evals/cases.ts.`);
  for (const n of notes) console.log(`Note: ${n}`);
}

main().catch((err) => {
  console.error(`\n${err.message}`);
  process.exit(1);
});
