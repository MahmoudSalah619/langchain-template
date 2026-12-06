// Copy the template from the repo root into template/, ready for `npm pack` / `npm publish`.
// Runs automatically before packing (the "prepack" script). The repo stays the single source of truth.

import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { listRepoFiles, PACKAGE_DIR, RENAMED, REPO_ROOT } from "../src/template.mjs";

const out = join(PACKAGE_DIR, "template");
rmSync(out, { recursive: true, force: true });

const files = listRepoFiles();
for (const file of files) {
  const dest = join(out, RENAMED[file] ?? file);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(REPO_ROOT, file), dest);
}
console.log(`template/: ${files.length} files from ${REPO_ROOT}`);
