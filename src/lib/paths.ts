import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const moduleDir = dirname(fileURLToPath(import.meta.url));

/** Skill directory, from the installed bundle or from source under vitest. */
export const SKILL_ROOT = existsSync(join(moduleDir, "..", "SKILL.md"))
  ? join(moduleDir, "..")
  : join(moduleDir, "..", "..", "skills", "glin");
