import type { Command } from "commander";
import { initKnowledgeBase } from "../lib/stamp.js";
import { runningScriptWarning } from "../lib/stamp-render.js";

export function registerInitCommand(program: Command): void {
  program
    .command("init")
    .summary("Initialize or complete a knowledge base")
    .description(
      `Initialize or complete a knowledge base at the given directory (default: cwd).

Creates raw/ sources/ wiki/ assets/, index.md, AGENTS.md with a versioned
glin-managed block, a CLAUDE.md import, and skill/work-directory .gitignore entries.
Existing index.md and human instructions are preserved.
Does not install the glin skill and does not stamp harness permission settings.

Safe to rerun: refreshes an existing managed block and fills in missing files.
Writes stamped files atomically. Malformed glin blocks still fail.
If a write fails, fix access to the reported path, then rerun glin init.
Does not run git init. Complete AGENTS.md with the user; see "Set up a KB" in the glin skill.`,
    )
    .argument("[directory]", "Target directory", ".")
    .action(async (directory: string) => {
      try {
        const result = await initKnowledgeBase(directory);
        const scriptWarning = runningScriptWarning(result.path);
        if (scriptWarning) console.error(scriptWarning);
        console.error(`glin init: initialized knowledge base at ${result.path}`);
        if (result.stamped.length > 0) {
          console.error(`glin init: wrote ${result.stamped.join(", ")}`);
        }
        console.error(`Complete AGENTS.md with the user; see "Set up a KB" in the glin skill.`);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown init error";
        console.error(`glin init: ${message}`);
        process.exitCode = 1;
      }
    });
}
