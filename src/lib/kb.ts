import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { findManagedBlock } from "./markers.js";
import { renderStamp } from "./stamp-render.js";
import { GLIN_VERSION } from "./version.js";

export { BEGIN_GLIN, END_GLIN, findManagedBlock } from "./markers.js";

/** Resolve the KB root from an optional --base-dir value (defaults to cwd). */
export function resolveBaseDir(baseDir?: string): string {
  return baseDir ? resolve(process.cwd(), baseDir) : process.cwd();
}

/**
 * One stale-stamp message, or undefined.
 * An older or missing version warns with the version line.
 * A current or newer version warns only when the hash is missing or different.
 * A newer version stamped with this glin's hash does not warn.
 * Malformed or absent blocks are init/upgrade's concern.
 */
export function checkStamp(root: string): string | undefined {
  const agentsPath = join(root, "AGENTS.md");
  if (!existsSync(agentsPath)) return undefined;
  const found = findManagedBlock(readFileSync(agentsPath, "utf8"));
  if (!found.ok) return undefined;
  const marker = found.block.match(/<!-- glin-version: (\d+\.\d+\.\d+)(?: ([0-9a-f]{12}))? -->/);
  const version = marker?.[1];
  const stampedHash = marker?.[2];
  if (versionIsOlder(version)) {
    return `glin: this KB was stamped by glin ${version ?? "unversioned"}; run glin upgrade`;
  }
  if (stampedHash !== renderStamp().hash) {
    return "glin: this KB's stamped files differ from this glin; run glin upgrade";
  }
  return undefined;
}

function versionIsOlder(version: string | undefined): boolean {
  if (!version) return true;
  const current = GLIN_VERSION.split(".").map(Number);
  const stamped = version.split(".").map(Number);
  const difference = stamped.findIndex((part, i) => part !== current[i]);
  return difference !== -1 && stamped[difference] < current[difference];
}

/** Ensure the base directory looks like a glin knowledge base (has raw/). */
export function requireBaseDir(baseDir?: string): string {
  const root = resolveBaseDir(baseDir);
  const rawDir = join(root, "raw");
  if (!existsSync(rawDir)) {
    throw new Error(
      `Not a knowledge base: raw/ directory not found in ${root}. Pass --base-dir or run from the KB root.`,
    );
  }
  return root;
}
