// Where the template files come from, and copying them into a new project.
//
// Published package: the files sit in template/ (written by scripts/build-template.mjs before packing).
// Inside the agent-template repo: there is no template/ folder, so the repo's own files are used directly.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = resolve(PACKAGE_DIR, "../..");
const BUNDLED = join(PACKAGE_DIR, "template");

/** Repo paths that are not part of the template: this CLI, and the maintainer's local tooling. */
const EXCLUDED = [/^packages\//, /^\.claude\//];

/** npm drops .gitignore files from published packages, so the template ships it under another name. */
export const RENAMED = { ".gitignore": "gitignore" };

/** A folder holding the template (or a project made from it). */
export const isTemplateDir = (dir) => existsSync(join(dir, "lib/agent/identity.ts")) && existsSync(join(dir, "package.json"));

/** Files the repo tracks, plus new files git doesn't ignore yet, minus the excluded paths. */
export function listRepoFiles(root = REPO_ROOT) {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" });
  return out
    .split("\0")
    .filter(Boolean)
    .filter((f) => !EXCLUDED.some((re) => re.test(f)))
    .filter((f) => existsSync(join(root, f))); // tracked but deleted in the working tree
}

export function walk(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (["node_modules", ".git", ".next", "packages"].includes(e.name) && dir === base) return [];
    const full = join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [relative(base, full)];
  });
}

/** The template source: a folder plus the files in it, with their names in the new project. */
export function locateTemplate() {
  if (existsSync(BUNDLED)) {
    const back = Object.fromEntries(Object.entries(RENAMED).map(([k, v]) => [v, k]));
    return { root: BUNDLED, files: walk(BUNDLED).map((from) => ({ from, to: back[from] ?? from })) };
  }
  if (isTemplateDir(REPO_ROOT) && existsSync(join(REPO_ROOT, ".git"))) {
    return { root: REPO_ROOT, files: listRepoFiles().map((f) => ({ from: f, to: f })) };
  }
  throw new Error("Template files not found. Reinstall create-viktor-agent, or run `npm run build:template` in the package.");
}

export function copyTemplate(target) {
  const { root, files } = locateTemplate();
  for (const { from, to } of files) {
    const dest = join(target, to);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(root, from), dest);
  }
  return files.length;
}
