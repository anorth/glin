import type { Command } from "commander";
import { initKnowledgeBase } from "../lib/stamp.js";
import { runningScriptWarning } from "../lib/stamp-render.js";

export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .summary("Initialize a new knowledge base")
    .description(
      `Initialize a new knowledge base at the given directory (default: cwd).

Creates raw/ sources/ wiki/ assets/, index.md, AGENTS.md with a versioned
glin-managed block, a CLAUDE.md import, .claude/agents/glin-extractor.md (Haiku),
.codex/agents/glin-extractor.toml (GPT-6 Luna),
and skill/work-directory .gitignore entries.
Existing index.md and human instructions are preserved.
Does not install the glin skill and does not stamp harness permission settings.

Refuses if AGENTS.md already has a glin block — use glin upgrade to refresh it.
Does not run git init. AGENTS.md placeholders are left for you to fill in.`,
    )
    .argument("[directory]", "Target directory", ".")
    .action(async (directory: string) => {
      try {
        const result = await initKnowledgeBase(directory);
        const scriptWarning = runningScriptWarning(result.path);
        if (scriptWarning) console.error(scriptWarning);
        console.error(`glin init: created knowledge base at ${result.path}`);
        console.error(`glin init: wrote ${result.stamped.join(", ")}`);
        console.error(`Edit AGENTS.md to describe your knowledge base`);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown init error";
        console.error(`glin init: ${message}`);
        process.exitCode = 1;
      }
    });
}
