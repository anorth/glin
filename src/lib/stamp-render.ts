import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { findManagedBlock } from "./markers.js";
import { SKILL_ROOT } from "./paths.js";
import { GLIN_VERSION } from "./version.js";

/** KB-relative path every stamped invocation uses, whichever script actually ran. */
export const INSTALLED_GLIN_SCRIPT = ".agents/skills/glin/scripts/glin.mjs";
export const GLIN_COMMAND = `node ${INSTALLED_GLIN_SCRIPT}`;

/** Stand-in for the hash while hashing, so the digest does not depend on itself. */
const STAMP_PLACEHOLDER = "stamp";

export type RenderedStamp = {
  agentsFile: string;
  block: string;
  hash: string;
};

/**
 * Stamped bytes for this glin. Takes no KB path: the command is a fixed relative
 * path, so two knowledge bases stamped by the same script get the same hash.
 */
export function renderStamp(): RenderedStamp {
  const agentsTemplate = readFileSync(join(SKILL_ROOT, "templates", "agents-md.md"), "utf8");
  const hashedBlock = managedBlock(fillAgents(agentsTemplate, STAMP_PLACEHOLDER));
  const hash = createHash("sha256").update(hashedBlock).digest("hex").slice(0, 12);
  const agentsFile = fillAgents(agentsTemplate, hash);
  return { agentsFile, block: managedBlock(agentsFile), hash };
}

function fillAgents(template: string, stamp: string): string {
  return template
    .replaceAll("{{GLIN_VERSION}}", GLIN_VERSION)
    .replaceAll("{{GLIN_STAMP}}", stamp)
    .replaceAll("{{GLIN_COMMAND}}", () => GLIN_COMMAND);
}

function managedBlock(text: string): string {
  const found = findManagedBlock(text);
  if (!found.ok) throw new Error("agents-md.md template has a malformed glin block");
  return found.block;
}

/** Warn when this process is not the KB's installed script, following symlinks. */
export function runningScriptWarning(root: string): string | undefined {
  const expected = join(root, INSTALLED_GLIN_SCRIPT);
  let actual: string;
  try {
    actual = realpathSync(process.argv[1]);
  } catch {
    actual = process.argv[1] ?? "(unknown)";
  }
  try {
    if (actual === realpathSync(expected)) return undefined;
  } catch {
    // The installed script is not there.
  }
  return `glin: running ${actual}, not ${expected}; stamped paths assume the installed skill`;
}
