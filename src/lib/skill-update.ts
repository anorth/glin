import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { INSTALLED_GLIN_SCRIPT } from "./stamp-render.js";

export const SKILL_NOT_UPDATED =
  "glin: the installed skill was not updated; refreshing stamped files anyway";

export type SkillUpdateResult = {
  /** Installed bundle to re-exec when its bytes changed. */
  reexec?: string;
  warning?: string;
};

/**
 * Refresh the KB's installed glin skill.
 * A lock entry with sourceType "local" is reinstalled with `npx skills add`.
 * skills 1.9.1's updater skips those entries, so upgrade does not call it for them.
 * Anything else runs `npx skills update glin -p -y`.
 */
export function updateInstalledSkill(root: string): SkillUpdateResult {
  const bundle = join(root, INSTALLED_GLIN_SCRIPT);
  const before = fileHash(bundle);
  if (lockEntry(root)?.sourceType === "local") {
    const source = localSkillSource(root);
    if (!source) return { warning: SKILL_NOT_UPDATED };
    return installLocal(root, bundle, before, source);
  }

  const update = runNpx(root, ["skills", "update", "glin", "-p", "-y"]);
  if (update.missing) return { warning: SKILL_NOT_UPDATED };
  const afterUpdate = fileHash(bundle);
  if (afterUpdate !== undefined && afterUpdate !== before) return { reexec: bundle };
  if (!update.ok || !lockHasGlin(root) || afterUpdate === undefined) return notUpdated(update.detail);
  return {};
}

function installLocal(
  root: string,
  bundle: string,
  before: string | undefined,
  source: string,
): SkillUpdateResult {
  const add = runNpx(root, ["skills", "add", source, "-y", "--skill", "glin", ...agentArgs(root)]);
  if (add.missing) return { warning: SKILL_NOT_UPDATED };
  if (!add.ok) return notUpdated(add.detail);
  const afterAdd = fileHash(bundle);
  if (afterAdd === undefined) return notUpdated(add.detail);
  if (afterAdd !== before) return { reexec: bundle };
  return {};
}

function notUpdated(detail?: string): SkillUpdateResult {
  return { warning: detail ? `${SKILL_NOT_UPDATED}: ${detail}` : SKILL_NOT_UPDATED };
}

function agentArgs(root: string): string[] {
  const args: string[] = [];
  if (linkOrFile(join(root, ".agents", "skills", "glin"))) args.push("-a", "codex");
  if (linkOrFile(join(root, ".claude", "skills", "glin"))) args.push("-a", "claude-code");
  if (args.length === 0) args.push("-a", "codex", "-a", "claude-code");
  return args;
}

function linkOrFile(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function localSkillSource(root: string): string | undefined {
  const entry = lockEntry(root);
  if (entry?.sourceType !== "local" || !entry.source) return undefined;
  return resolve(root, entry.source);
}

function lockHasGlin(root: string): boolean {
  return lockEntry(root) !== undefined;
}

function lockEntry(root: string): { source?: string; sourceType?: string } | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(root, "skills-lock.json"), "utf8")) as {
      skills?: { glin?: { source?: string; sourceType?: string } };
    };
    return parsed.skills?.glin;
  } catch {
    return undefined;
  }
}

function fileHash(path: string): string | undefined {
  try {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
  } catch {
    return undefined;
  }
}

function runNpx(root: string, args: string[]): { ok: boolean; missing: boolean; detail?: string } {
  const result = spawnSync("npx", ["--yes", ...args], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
    // Ignore stdout so an npx grandchild cannot hold the pipe open past the timeout.
    killSignal: "SIGKILL",
    stdio: ["ignore", "ignore", "pipe"],
  });
  const detail = lastStderrLine(result.stderr);
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") {
    return { ok: false, missing: true };
  }
  return { ok: result.status === 0, missing: false, detail };
}

function lastStderrLine(stderr: string | null | undefined): string | undefined {
  const line = stderr
    ?.split(/\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);
  return line || undefined;
}
