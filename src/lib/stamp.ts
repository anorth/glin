import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import pkg from "../../package.json" with { type: "json" };
import { BEGIN_GLIN, END_GLIN, resolveBaseDir } from "./kb.js";
import { SKILL_ROOT } from "./paths.js";

export type InitResult = {
  path: string;
  created: string[];
  stamped: string[];
};

export type UpgradeResult = {
  path: string;
  refreshed: string[];
};

/** Create a new KB at directory (default cwd). Refuses if a glin block already exists. */
export async function initKnowledgeBase(directory?: string): Promise<InitResult> {
  const root = resolveBaseDir(directory);
  const agentsPath = join(root, "AGENTS.md");
  const existing = existsSync(agentsPath) ? await readFile(agentsPath, "utf8") : undefined;
  if (existing?.includes(BEGIN_GLIN)) {
    throw new Error(
      `AGENTS.md already has a glin block in ${root}; use glin upgrade to refresh tool-owned content.`,
    );
  }

  await mkdir(root, { recursive: true });
  const created: string[] = [];
  for (const dir of SKELETON_DIRS) {
    await mkdir(join(root, dir), { recursive: true });
    created.push(`${dir}/`);
  }

  const template = await agentsTemplate(root);
  await writeFile(
    agentsPath,
    existing === undefined ? template : appendText(existing, extractManagedBlock(template)),
  );
  const stamped = ["AGENTS.md"];
  const indexPath = join(root, "index.md");
  if (!existsSync(indexPath)) {
    await writeFile(indexPath, await readFile(join(SKILL_ROOT, "templates", "index.md")));
    stamped.push("index.md");
  }
  await stampSupportFiles(root);
  stamped.push("CLAUDE.md", ".gitignore", ".claude/agents/glin-extractor.md", ".codex/agents/glin-extractor.toml");

  return { path: root, created, stamped };
}

/** Refresh tool-owned content in an existing KB. */
export async function upgradeKnowledgeBase(directory?: string): Promise<UpgradeResult> {
  const root = resolveBaseDir(directory);
  const agentsPath = join(root, "AGENTS.md");
  if (!existsSync(agentsPath)) {
    throw new Error(`AGENTS.md not found in ${root}; not a glin knowledge base?`);
  }

  const managed = extractManagedBlock(await agentsTemplate(root));
  const existing = await readFile(agentsPath, "utf8");
  await writeFile(agentsPath, replaceManagedBlock(existing, managed));
  await stampSupportFiles(root);

  return {
    path: root,
    refreshed: [
      "AGENTS.md (managed block)", "CLAUDE.md", ".gitignore",
      ".claude/agents/glin-extractor.md", ".codex/agents/glin-extractor.toml",
    ],
  };
}

const SKELETON_DIRS = ["raw", "sources", "wiki", "assets"] as const;

async function agentsTemplate(root: string): Promise<string> {
  const template = await readFile(join(SKILL_ROOT, "templates", "agents-md.md"), "utf8");
  return template.replaceAll("{{GLIN_VERSION}}", pkg.version).replaceAll("{{GLIN_COMMAND}}", () => glinCommand(root));
}

function glinCommand(root: string): string {
  const script = relative(root, join(SKILL_ROOT, "scripts", "glin.mjs"));
  const quotedScript = /^[a-zA-Z0-9_./-]+$/.test(script) ? script : `'${script.replaceAll("'", "'\\''")}'`;
  return `node ${quotedScript}`;
}

const CLAUDE_FILE_TOOLS = "Use the Read and Write tools for files. Use Bash only to invoke the glin script.";
const CODEX_FILE_TOOLS = "Read files with chunked shell reads. Write them with apply_patch, or with the shell when apply_patch cannot express the write.";

async function extractorInstructions(root: string): Promise<{ claude: string; codex: string }> {
  const wrapper = await readFile(join(SKILL_ROOT, "templates", "extractor.md"), "utf8");
  const [html, pdf, summary] = await Promise.all(
    ["extract-html.md", "extract-pdf.md", "summary.md"].map((file) => readFile(join(SKILL_ROOT, "prompts", file), "utf8")),
  );
  const shared = wrapper.replaceAll("{{GLIN_COMMAND}}", () => glinCommand(root))
    .replaceAll("{{EXTRACT_HTML}}", () => html.trimEnd())
    .replaceAll("{{EXTRACT_PDF}}", () => pdf.trimEnd())
    .replaceAll("{{SUMMARY}}", () => summary.trimEnd());
  return {
    claude: shared.replaceAll("{{FILE_TOOLS}}", () => CLAUDE_FILE_TOOLS),
    codex: shared.replaceAll("{{FILE_TOOLS}}", () => CODEX_FILE_TOOLS),
  };
}

async function stampSupportFiles(root: string): Promise<void> {
  await appendMissingLines(join(root, "CLAUDE.md"), ["@AGENTS.md"]);
  await appendMissingLines(join(root, ".gitignore"), [".claude/skills/", ".agents/skills/", ".glin/work/"]);
  const agentDir = join(root, ".claude", "agents");
  await mkdir(agentDir, { recursive: true });
  const { claude: claudeInstructions, codex: codexInstructions } = await extractorInstructions(root);
  await writeFile(join(agentDir, "glin-extractor.md"), [
    "---",
    "name: glin-extractor",
    "description: Extract one archived HTML article or PDF faithfully into a glin source node.",
    "model: haiku",
    "tools: Read, Write, Bash",
    "---",
    "",
    claudeInstructions,
  ].join("\n"));
  const codexAgentDir = join(root, ".codex", "agents");
  await mkdir(codexAgentDir, { recursive: true });
  // JSON string escapes are valid in TOML basic strings; preserve prompt and shell-path quoting verbatim.
  await writeFile(join(codexAgentDir, "glin-extractor.toml"), [
    'name = "glin-extractor"',
    'description = "Extract one archived HTML article or PDF faithfully into a glin source node."',
    'model = "gpt-6-luna"',
    'model_reasoning_effort = "high"',
    `developer_instructions = ${JSON.stringify(codexInstructions)}`,
    "",
  ].join("\n"));
}

async function appendMissingLines(path: string, lines: string[]): Promise<void> {
  const existing = existsSync(path) ? await readFile(path, "utf8") : "";
  const present = new Set(existing.split(/\r?\n/).map((line) => line.trimEnd()));
  const missing = lines.filter((line) => !present.has(line));
  if (missing.length > 0) {
    await writeFile(path, existing + (existing && !existing.endsWith("\n") ? "\n" : "") + missing.join("\n") + "\n");
  }
}

function appendText(existing: string, text: string): string {
  return existing + (existing && !existing.endsWith("\n") ? "\n" : "") + "\n" + text + "\n";
}

/** Extract the delimited glin-managed block (markers inclusive) from AGENTS.md text. */
function extractManagedBlock(text: string): string {
  const start = text.indexOf(BEGIN_GLIN);
  const end = text.indexOf(END_GLIN);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`missing ${BEGIN_GLIN} … ${END_GLIN} markers`);
  }
  return text.slice(start, end + END_GLIN.length);
}

/** Replace the managed block in AGENTS.md text; human-owned content outside markers is preserved. */
function replaceManagedBlock(text: string, block: string): string {
  const start = text.indexOf(BEGIN_GLIN);
  const end = text.indexOf(END_GLIN);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`AGENTS.md missing ${BEGIN_GLIN} … ${END_GLIN} markers; cannot upgrade managed block`);
  }
  return text.slice(0, start) + block + text.slice(end + END_GLIN.length);
}
