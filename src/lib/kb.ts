import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pkg from "../../package.json" with { type: "json" };

export const BEGIN_GLIN = "<!-- BEGIN GLIN -->";
export const END_GLIN = "<!-- END GLIN -->";

/** Resolve the KB root from an optional --base-dir value (defaults to cwd). */
export function resolveBaseDir(baseDir?: string, warn = true): string {
  const root = baseDir ? resolve(process.cwd(), baseDir) : process.cwd();
  const agentsPath = join(root, "AGENTS.md");
  if (warn && existsSync(agentsPath)) {
    const agents = readFileSync(agentsPath, "utf8");
    const start = agents.indexOf(BEGIN_GLIN);
    const end = agents.indexOf(END_GLIN);
    if (start !== -1 && end > start) {
      const version = agents.slice(start, end).match(/<!-- glin-version: (\d+\.\d+\.\d+) -->/)?.[1];
      const current = pkg.version.split(".").map(Number);
      const stamped = (version ?? "0.0.0").split(".").map(Number);
      const difference = stamped.findIndex((part, i) => part !== current[i]);
      if (!version || (difference !== -1 && stamped[difference] < current[difference])) {
        console.error(`glin: this KB was stamped by glin ${version ?? "unversioned"}; run glin upgrade`);
      }
    }
  }
  return root;
}

/** Ensure the base directory looks like a glin knowledge base (has raw/). */
export function requireBaseDir(baseDir?: string, warn = true): string {
  const root = resolveBaseDir(baseDir, warn);
  const rawDir = join(root, "raw");
  if (!existsSync(rawDir)) {
    throw new Error(
      `Not a knowledge base: raw/ directory not found in ${root}. Pass --base-dir or run from the KB root.`,
    );
  }
  return root;
}
