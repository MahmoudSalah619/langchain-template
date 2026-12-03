import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { AGENT } from "../identity";

/**
 * A skill is a playbook the agent loads only when a request needs it (progressive disclosure): the system
 * prompt lists each skill's name and description, and the full instructions arrive through load_skill.
 * That keeps the always-on prompt short and each playbook detailed.
 *
 * Every .md file in this folder is a skill: a name and description between "---" lines, then the playbook.
 * "{name}" and "{owner}" in a playbook become the agent's name and owner (identity.ts). Skills are loaded
 * whole, not through document search, because following half a playbook is worse than not having it.
 */
export type Skill = {
  /** kebab-case id the model passes to load_skill */
  name: string;
  /** One line shown in the system prompt so the model knows when to load it */
  description: string;
  /** The full playbook, returned by load_skill */
  instructions: string;
};

// next.config.ts lists these files in outputFileTracingIncludes so they're deployed with the chat route.
const SKILLS_DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), "lib/agent/skills");

export function parseSkill(file: string, raw: string): Skill {
  const match = raw.replace(/\r\n/g, "\n").match(/^---\nname: (.+)\ndescription: (.+)\n---\n([\s\S]+)$/);
  if (!match) throw new Error(`Skill ${file} needs "name" and "description" between "---" lines, then instructions`);
  const [, name, description, body] = match;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name.trim())) throw new Error(`Skill ${file}: name must be kebab-case`);
  return {
    name: name.trim(),
    description: description.trim(),
    instructions: body.trim().replaceAll("{name}", AGENT.name).replaceAll("{owner}", AGENT.owner),
  };
}

export const SKILLS: readonly Skill[] = readdirSync(SKILLS_DIR)
  .filter((f) => f.endsWith(".md"))
  .sort()
  .map((f) => parseSkill(f, readFileSync(path.join(SKILLS_DIR, f), "utf8")));

export const SKILL_NAMES = SKILLS.map((s) => s.name) as [string, ...string[]];

export function getSkill(name: string): Skill | undefined {
  return SKILLS.find((s) => s.name === name);
}

/** The short list that goes in the system prompt. */
export const SKILL_CATALOG = SKILLS.map((s) => `- ${s.name}: ${s.description}`).join("\n");
