import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { findManagedBlock } from "./markers.js";
import { SKILL_ROOT } from "./paths.js";
import { GLIN_VERSION } from "./version.js";

/** KB-relative path every stamped invocation uses, whichever script actually ran. */
export const INSTALLED_GLIN_SCRIPT = ".agents/skills/glin/scripts/glin.mjs";
export const GLIN_COMMAND = `node ${INSTALLED_GLIN_SCRIPT}`;

export const EXTRACTOR_NAME = "glin-extractor";
export const EXTRACTOR_DESCRIPTION =
  "Extract one archived HTML article or PDF faithfully into a glin source node.";

const CLAUDE_FILE_TOOLS = "Use the Read and Write tools for files. Use Bash only to invoke the glin script.";
const CODEX_FILE_TOOLS =
  "Read files with chunked shell reads. Write them with apply_patch, or with the shell when apply_patch cannot express the write.";

/** Stand-in for the hash while hashing, so the digest does not depend on itself. */
const STAMP_PLACEHOLDER = "stamp";

export type RenderedStamp = {
  agentsFile: string;
  block: string;
  claudeAgent: string;
  codexAgent: string;
  hash: string;
};

/**
 * Stamped bytes for this glin. Takes no KB path: the command is a fixed relative
 * path, so two knowledge bases stamped by the same script get the same hash.
 */
export function renderStamp(): RenderedStamp {
  const agentsTemplate = readFileSync(join(SKILL_ROOT, "templates", "agents-md.md"), "utf8");
  const claudeBody = extractorBody(CLAUDE_FILE_TOOLS);
  const codexBody = extractorBody(CODEX_FILE_TOOLS);
  const claudeAgent = claudeAgentFile(claudeBody);
  const codexAgent = codexAgentFile(codexBody);
  const hashedBlock = managedBlock(fillAgents(agentsTemplate, STAMP_PLACEHOLDER));
  const hash = createHash("sha256")
    .update(hashedBlock)
    .update("\0")
    .update(claudeAgent)
    .update("\0")
    .update(codexAgent)
    .digest("hex")
    .slice(0, 12);
  const agentsFile = fillAgents(agentsTemplate, hash);
  return { agentsFile, block: managedBlock(agentsFile), claudeAgent, codexAgent, hash };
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

function extractorBody(fileTools: string): string {
  const wrapper = readFileSync(join(SKILL_ROOT, "templates", "extractor.md"), "utf8");
  const html = readFileSync(join(SKILL_ROOT, "prompts", "extract-html.md"), "utf8").trimEnd();
  const pdf = readFileSync(join(SKILL_ROOT, "prompts", "extract-pdf.md"), "utf8").trimEnd();
  const summary = readFileSync(join(SKILL_ROOT, "prompts", "summary.md"), "utf8").trimEnd();
  return wrapper
    .replaceAll("{{GLIN_COMMAND}}", () => GLIN_COMMAND)
    .replaceAll("{{EXTRACT_HTML}}", () => html)
    .replaceAll("{{EXTRACT_PDF}}", () => pdf)
    .replaceAll("{{SUMMARY}}", () => summary)
    .replaceAll("{{FILE_TOOLS}}", () => fileTools);
}

function claudeAgentFile(body: string): string {
  return [
    "---",
    `name: ${EXTRACTOR_NAME}`,
    `description: ${EXTRACTOR_DESCRIPTION}`,
    "model: haiku",
    "tools: Read, Write, Bash",
    "---",
    "",
    body,
  ].join("\n");
}

function codexAgentFile(body: string): string {
  return [
    `name = ${JSON.stringify(EXTRACTOR_NAME)}`,
    `description = ${JSON.stringify(EXTRACTOR_DESCRIPTION)}`,
    'model = "gpt-6-luna"',
    'model_reasoning_effort = "high"',
    `developer_instructions = ${tomlMultilineBasic(body)}`,
    "",
  ].join("\n");
}

/** TOML multiline basic string. Newlines and tabs stay literal so the value diffs line by line. */
export function tomlMultilineBasic(value: string): string {
  let escaped = "";
  for (const char of value.replaceAll("\\", "\\\\")) {
    const code = char.codePointAt(0) ?? 0;
    // Keep newlines and tabs. Escape other controls, including DEL.
    if (code <= 0x08 || (code >= 0x0b && code <= 0x1f) || code === 0x7f) {
      escaped += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      escaped += char;
    }
  }
  return `"""\n${escaped.replaceAll('"""', '""\\"')}"""`;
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
