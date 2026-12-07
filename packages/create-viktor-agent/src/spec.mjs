// The agent specification: every value a new project can be set up with, its default, and its check.
// Sources, later ones winning: defaults, a JSON file (--config), command-line flags, the interactive prompts.

import { readdirSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

/** The template's own values. Text equal to these is what gets replaced. */
export const TEMPLATE_VALUES = {
  name: "Atlas",
  owner: "Agent Template",
  packageName: "agent-template",
};

export const PROVIDERS = ["openrouter", "openai", "anthropic", "ollama"];

/** The environment variable holding each provider's key (Ollama runs locally and needs none). Matches lib/agent/config.ts. */
export const API_KEY_VARS = {
  openrouter: "OPENROUTER_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  ollama: null,
};

/** Models that draft an identity from a brief, when no model is chosen. One-off and short, so a strong model is worth it. */
export const DRAFT_MODELS = {
  openrouter: "z-ai/glm-5.3-flash",
  openai: "gpt-5-mini",
  anthropic: "claude-opus-5-5",
  ollama: "qwen3",
};

/** The identity fields written to lib/agent/identity.ts. */
export const IDENTITY_FIELDS = ["name", "owner", "purpose", "inScope", "outOfScope", "personality", "replyLanguage", "greeting", "suggestions"];
export const DOC_MODES = ["move", "keep", "remove"];

export const DEFAULTS = {
  /** The assistant's name, also used for the project folder and package. Taken from the folder when empty. */
  name: "",
  /** What it belongs to: a product, company or app. The name when empty. */
  owner: "",
  /** Completes "You are {name}, the assistant that …". Derived from the owner when empty. */
  purpose: "",
  /** Chat model provider, written to .env.example as CHAT_PROVIDER. */
  provider: "openrouter",
  /** A model id for that provider (CHAT_MODEL). Empty keeps the provider's default from config.ts. */
  model: "",
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  /** "the user's language", or a language name such as "English". */
  replyLanguage: "the user's language",
  /** Optional lists for identity.ts. Left empty, they get defaults that fit the owner (personality keeps the template's). */
  inScope: [],
  outOfScope: [],
  personality: [],
  suggestions: [],
  greeting: "",
  /** A short description of the agent. When set, a model drafts the identity from it (fields set explicitly win). */
  identityBrief: "",
  /** The template's own documents in knowledge/: move to docs/template-guide/, keep, or remove. */
  templateDocs: "move",
  /** A folder of Markdown documents to copy into knowledge/. */
  knowledge: "",
  features: {
    /** Memgraph vector index and graph tools (Docker). Without it, search runs in memory. */
    memgraph: false,
    /** The demo set_theme tool, an example of a tool that changes the page. */
    demoTool: false,
  },
};

/** "my-agent" -> "My Agent", for a name taken from a folder. */
export const titleCase = (text) => slugify(text).split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

/** "~/docs" -> an absolute path. */
export const resolvePath = (p) => resolve(p.replace(/^~(?=$|\/)/, homedir()));

export const markdownFiles = (dir) => readdirSync(dir).filter((f) => f.endsWith(".md"));

/** Lowercase, dash-separated, safe as an npm package name and a folder. */
export function slugify(text) {
  return String(text)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

const nonEmpty = (label) => (v) => (String(v ?? "").trim() ? undefined : `Enter ${label}.`);
const stringList = (min, label) => (v) =>
  Array.isArray(v) && v.every((x) => typeof x === "string" && x.trim()) && (v.length === 0 || v.length >= min)
    ? undefined
    : `Use a list of ${min > 1 ? `at least ${min} ` : ""}non-empty strings for ${label}.`;

/** Each check returns an error message, or nothing when the value is fine. */
export const checks = {
  name: nonEmpty("a name"),
  owner: nonEmpty("what the assistant belongs to"),
  purpose: nonEmpty("a purpose"),
  provider: (v) => (PROVIDERS.includes(v) ? undefined : `Use one of: ${PROVIDERS.join(", ")}.`),
  model: (v) => (/^[^\s"'`]*$/.test(v ?? "") ? undefined : "A model id has no spaces or quotes."),
  timeZone: (v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
    } catch {
      return "Use an IANA time zone, like Europe/London.";
    }
  },
  replyLanguage: nonEmpty("a reply language"),
  templateDocs: (v) => (DOC_MODES.includes(v) ? undefined : `Use one of: ${DOC_MODES.join(", ")}.`),
  knowledge: (v) => {
    if (!v) return;
    try {
      if (markdownFiles(resolvePath(v)).length) return;
    } catch {}
    return `No Markdown (.md) files in ${v}.`;
  },
  // The fixed out-of-scope reply names the first two in-scope topics.
  inScope: stringList(2, "inScope"),
  outOfScope: stringList(1, "outOfScope"),
  personality: stringList(1, "personality"),
  suggestions: stringList(1, "suggestions"),
};

/** Deep-merge plain objects; arrays and other values replace. Undefined values are skipped. */
export function merge(base, ...layers) {
  const out = structuredClone(base);
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer ?? {})) {
      if (v === undefined) continue;
      out[k] = v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" ? merge(out[k], v) : v;
    }
  }
  return out;
}

export const defaultPurpose = (owner) => `helps ${owner}'s users with questions about ${owner}`;

/** Fill derived values and check everything. Throws one error listing every problem. */
export function finalize(spec, projectName) {
  const s = merge(DEFAULTS, spec);
  for (const k of ["name", "owner", "purpose", "model", "greeting", "replyLanguage", "identityBrief", "knowledge"]) s[k] = String(s[k] ?? "").trim();
  s.name ||= "Atlas";
  s.owner ||= s.name;
  s.purpose ||= defaultPurpose(s.owner);
  s.greeting ||= `Hi, I'm ${s.name}. How can I help?`;
  s.projectName = slugify(projectName || s.owner) || "my-agent";

  const problems = [];
  for (const key of ["name", "owner", "purpose", "provider", "model", "timeZone", "replyLanguage", "templateDocs", "knowledge", "inScope", "outOfScope", "personality", "suggestions"]) {
    const err = checks[key](s[key]);
    if (err) problems.push(`${key}: ${err}`);
  }
  for (const [k, v] of Object.entries(s.features)) {
    if (!(k in DEFAULTS.features)) problems.push(`features.${k}: unknown feature (known: ${Object.keys(DEFAULTS.features).join(", ")}).`);
    else if (typeof v !== "boolean") problems.push(`features.${k}: use true or false.`);
  }
  if (problems.length) throw new Error(`The agent settings have problems:\n  - ${problems.join("\n  - ")}`);
  return s;
}
