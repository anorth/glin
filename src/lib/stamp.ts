import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BEGIN_GLIN, END_GLIN, findManagedBlock, resolveBaseDir } from "./kb.js";
import { SKILL_ROOT } from "./paths.js";
import { renderStamp, type RenderedStamp } from "./stamp-render.js";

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

/** Create a new KB at directory (default cwd). Refuses if a glin block already exists. */
export async function initKnowledgeBase(directory?: string): Promise<InitResult> {
  const root = resolveBaseDir(directory);
  const agentsPath = join(root, "AGENTS.md");
  const existing = existsSync(agentsPath) ? await readFile(agentsPath, "utf8") : undefined;
  if (existing !== undefined) {
    const found = findManagedBlock(existing);
    if (found.ok) {
      throw new Error(
        `AGENTS.md already has a glin block in ${root}; use glin upgrade to refresh tool-owned content.`,
      );
    }
    if (found.reason === "malformed") {
      throw new Error(`AGENTS.md has a malformed glin block in ${root}.`);
    }
  }

  await mkdir(root, { recursive: true });
  const created: string[] = [];
  for (const dir of SKELETON_DIRS) {
    await mkdir(join(root, dir), { recursive: true });
    created.push(`${dir}/`);
  }

  const rendered = renderStamp();
  await writeFile(
    agentsPath,
    existing === undefined ? rendered.agentsFile : appendText(existing, rendered.block),
  );
  const stamped = ["AGENTS.md"];
  const indexPath = join(root, "index.md");
  if (!existsSync(indexPath)) {
    await writeFile(indexPath, await readFile(join(SKILL_ROOT, "templates", "index.md")));
    stamped.push("index.md");
  }
  stamped.push(...await stampSupportFiles(root, rendered));
  return { path: root, created, stamped };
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
  const found = findManagedBlock(existing);
  if (!found.ok) {
    throw new Error(
      found.reason === "malformed"
        ? `AGENTS.md has a malformed glin block in ${root}.`
        : `AGENTS.md missing ${BEGIN_GLIN} … ${END_GLIN} markers; cannot upgrade managed block`,
    );
  }

  const rendered = renderStamp();
  const next = existing.slice(0, found.start) + rendered.block + existing.slice(found.end);
  const refreshed: string[] = [];
  if (next !== existing) {
    await writeFile(agentsPath, next);
    refreshed.push("AGENTS.md (managed block)");
  }
  refreshed.push(...await stampSupportFiles(root, rendered));
  return { path: root, refreshed };
}

/** Paths whose bytes changed. Extractor definitions are rewritten only when content differs. */
async function stampSupportFiles(root: string, rendered: RenderedStamp): Promise<string[]> {
  const changed: string[] = [];
  const claudePath = join(root, "CLAUDE.md");
  if (!sameFile(claudePath, join(root, "AGENTS.md"))) {
    if (await appendMissingLines(claudePath, ["@AGENTS.md"])) changed.push("CLAUDE.md");
  }
  if (await appendMissingLines(join(root, ".gitignore"), GITIGNORE_ENTRIES, gitignoreKey)) {
    changed.push(".gitignore");
  }
  if (await writeIfChanged(join(root, ".claude", "agents", "glin-extractor.md"), rendered.claudeAgent)) {
    changed.push(".claude/agents/glin-extractor.md");
  }
  if (await writeIfChanged(join(root, ".codex", "agents", "glin-extractor.toml"), rendered.codexAgent)) {
    changed.push(".codex/agents/glin-extractor.toml");
  }
  return changed;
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

async function writeIfChanged(path: string, content: string): Promise<boolean> {
  const existing = existsSync(path) ? await readFile(path, "utf8") : undefined;
  if (existing === content) return false;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
  return true;
}

async function appendMissingLines(
  path: string,
  lines: string[],
  key: (line: string) => string = (line) => line.trimEnd(),
): Promise<boolean> {
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const present = new Set(existing.split(/\r?\n/).map(key));
  const missing = lines.filter((line) => !present.has(key(line)));
  if (missing.length === 0) return false;
  await writeFile(path, existing + (existing && !existing.endsWith("\n") ? "\n" : "") + missing.join("\n") + "\n");
  return true;
}

function appendText(existing: string, text: string): string {
  return existing + (existing && !existing.endsWith("\n") ? "\n" : "") + "\n" + text + "\n";
}
