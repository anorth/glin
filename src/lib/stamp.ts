import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { BEGIN_GLIN, END_GLIN, findManagedBlock, resolveBaseDir } from "./kb.js";
import { SKILL_ROOT } from "./paths.js";
import { renderStamp } from "./stamp-render.js";

export type InitResult = {
  path: string;
  created: string[];
  stamped: string[];
};

export type UpgradeResult = {
  path: string;
  refreshed: string[];
};

const SKELETON_DIRS = ["raw", "sources", "wiki", "assets"] as const;
const GITIGNORE_ENTRIES = [".claude/skills/", ".agents/skills/", ".glin/work/"];

/** Initialize or complete a KB at directory (default cwd), preserving human-owned content. */
export async function initKnowledgeBase(directory?: string): Promise<InitResult> {
  const root = resolveBaseDir(directory);
  const agentsPath = join(root, "AGENTS.md");
  const existing = existsSync(agentsPath) ? await readFile(agentsPath, "utf8") : undefined;
  const changed = await stampKnowledgeBase(root, existing, "init");
  return {
    path: root,
    created: changed.filter((path) => SKELETON_DIRS.some((dir) => path === `${dir}/`)),
    stamped: changed.filter((path) => !path.endsWith("/")),
  };
}

/** Throw unless the directory has AGENTS.md with a well-formed glin block. Returns the root. */
export function requireUpgradeable(directory?: string): string {
  const root = resolveBaseDir(directory);
  const agentsPath = join(root, "AGENTS.md");
  if (!existsSync(agentsPath)) {
    throw new Error(`AGENTS.md not found in ${root}; not a glin knowledge base?`);
  }
  const found = findManagedBlock(readFileSync(agentsPath, "utf8"));
  if (!found.ok) {
    throw new Error(
      found.reason === "malformed"
        ? `AGENTS.md has a malformed glin block in ${root}.`
        : `AGENTS.md missing ${BEGIN_GLIN} … ${END_GLIN} markers; cannot upgrade managed block`,
    );
  }
  return root;
}

/** Refresh tool-owned content in an existing KB. Does not update the installed skill. */
export async function upgradeKnowledgeBase(directory?: string): Promise<UpgradeResult> {
  const root = requireUpgradeable(directory);
  const agentsPath = join(root, "AGENTS.md");
  const existing = await readFile(agentsPath, "utf8");
  const changed = await stampKnowledgeBase(root, existing, "upgrade");
  return {
    path: root,
    refreshed: changed.map((path) => path === "AGENTS.md" ? "AGENTS.md (managed block)" : path),
  };
}

/** One stamping order and change list for init and upgrade, including partial failures. */
async function stampKnowledgeBase(root: string, existing: string | undefined, command: "init" | "upgrade"): Promise<string[]> {
  const found = findManagedBlock(existing ?? "");
  if (!found.ok && found.reason === "malformed") {
    throw new Error(`AGENTS.md has a malformed glin block in ${root}.`);
  }
  const rendered = renderStamp();
  const agents = existing === undefined ? rendered.agentsFile
    : found.ok ? existing.slice(0, found.start) + rendered.block + existing.slice(found.end)
    : appendText(existing, rendered.block);
  const changed: string[] = [];
  let pendingPath = root;

  async function ensureDirectory(path: string): Promise<void> {
    if (!existsSync(path)) await ensureDirectory(dirname(path));
    pendingPath = path;
    const created = await mkdir(path, { recursive: true });
    if (created !== undefined) changed.push(`${relative(root, path) || "."}/`);
  }

  async function writeIfChanged(path: string, content: string): Promise<void> {
    pendingPath = path;
    const previous = existsSync(path) ? await readFile(path, "utf8") : undefined;
    if (previous === content) return;
    await ensureDirectory(dirname(path));
    pendingPath = path;
    // Follow existing links, as the previous in-place write did, and retain private file modes.
    const destination = previous === undefined ? path : realpathSync(path);
    const mode = previous === undefined ? undefined : (await stat(destination)).mode;
    const temporary = join(dirname(destination), `.glin-${randomUUID()}.tmp`);
    try {
      const file = await open(temporary, "wx", mode);
      try {
        await file.writeFile(content);
        if (mode !== undefined) await file.chmod(mode);
      } finally {
        await file.close();
      }
      await rename(temporary, destination);
      changed.push(relative(root, path));
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function appendMissingLines(
    path: string,
    lines: string[],
    key: (line: string) => string = (line) => line.trimEnd(),
  ): Promise<void> {
    pendingPath = path;
    const previous = existsSync(path) ? await readFile(path, "utf8") : "";
    const present = new Set(previous.split(/\r?\n/).map(key));
    const missing = lines.filter((line) => !present.has(key(line)));
    if (missing.length === 0) return;
    await writeIfChanged(path, previous + (previous && !previous.endsWith("\n") ? "\n" : "") + missing.join("\n") + "\n");
  }

  try {
    await writeIfChanged(join(root, "AGENTS.md"), agents);
    const claudePath = join(root, "CLAUDE.md");
    if (!sameFile(claudePath, join(root, "AGENTS.md"))) {
      await appendMissingLines(claudePath, ["@AGENTS.md"]);
    }
    await appendMissingLines(join(root, ".gitignore"), GITIGNORE_ENTRIES, gitignoreKey);
    if (command === "init") {
      const indexPath = join(root, "index.md");
      if (!existsSync(indexPath)) {
        await writeIfChanged(indexPath, await readFile(join(SKILL_ROOT, "templates", "index.md"), "utf8"));
      }
      for (const dir of SKELETON_DIRS) await ensureDirectory(join(root, dir));
    }
    return changed;
  } catch (error) {
    const path = pendingPath;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Failed to stamp ${path}: ${message}\n`
      + (changed.length > 0 ? `Already created or changed in ${root}:\n${changed.map((path) => `  ${path}`).join("\n")}\n`
        : "Nothing was changed.\n")
      + `Fix access to ${path}, then rerun glin ${command}.`,
      { cause: error },
    );
  }
}

function sameFile(a: string, b: string): boolean {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}

/** `/x/`, `x/`, and `/x` are one gitignore entry. */
function gitignoreKey(line: string): string {
  return line.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

function appendText(existing: string, text: string): string {
  return existing + (existing && !existing.endsWith("\n") ? "\n" : "") + "\n" + text + "\n";
}
