import type { Command } from "commander";
import { upgradeKnowledgeBase } from "../lib/stamp.js";

export function registerUpgradeCommand(program: Command): void {
  program
    .command("upgrade")
    .summary("Refresh glin-owned content in an existing knowledge base")
    .description(
      `Refresh tool-owned content in an existing knowledge base (default: cwd).

Regenerates the versioned glin-managed block inside AGENTS.md, preserving all
human-owned content outside the markers. Adds a CLAUDE.md import and missing
skill/work-directory .gitignore entries. Regenerates .claude/agents/glin-extractor.md
(Haiku) and .codex/agents/glin-extractor.toml (GPT-6 Luna). Does not touch skills or .pi/.

Requires AGENTS.md with BEGIN/END GLIN markers. Does not touch index.md or
skeleton directories.`,
    )
    .argument("[directory]", "Knowledge base root", ".")
    .action(async (directory: string) => {
      try {
        const result = await upgradeKnowledgeBase(directory);
        console.error(`glin upgrade: refreshed ${result.path}`);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown upgrade error";
        console.error(`glin upgrade: ${message}`);
        process.exitCode = 1;
      }
    });
}
