import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { join } from "node:path";
import type { Command } from "commander";
import { updateInstalledSkill } from "../lib/skill-update.js";
import { requireUpgradeable, upgradeKnowledgeBase } from "../lib/stamp.js";
import { runningScriptWarning } from "../lib/stamp-render.js";

export function registerUpgradeCommand(program: Command): void {
  program
    .command("upgrade")
    .summary("Refresh glin-owned content in an existing knowledge base")
    .description(
      `Refresh tool-owned content in an existing knowledge base (default: cwd).

Updates the installed glin skill, then regenerates the versioned glin-managed
block inside AGENTS.md, preserving human-owned content outside the markers.
Adds a CLAUDE.md import and missing skill/work-directory .gitignore entries.
Regenerates .claude/agents/glin-extractor.md (Haiku) and
.codex/agents/glin-extractor.toml (GPT-6 Luna). Does not touch .pi/.

Runs \`npx skills update glin -p -y\`, or \`npx skills add\` when the lock
says the install is local. If the installed bundle changes, upgrade re-runs
itself from that bundle. --skip-skill-update refreshes only the stamped files.
If the skill cannot be updated, upgrade warns once and still stamps.

Requires AGENTS.md with BEGIN/END GLIN markers. Does not touch index.md or
skeleton directories.`,
    )
    .argument("[directory]", "Knowledge base root", ".")
    .option("--skip-skill-update", "Refresh stamped files without running npx skills update")
    .action(async (directory: string, options: { skipSkillUpdate?: boolean }) => {
      try {
        const root = requireUpgradeable(directory);
        if (!options.skipSkillUpdate) {
          const update = updateInstalledSkill(root);
          if (update.reexec) {
            reexecUpgrade(update.reexec, directory);
            return;
          }
          if (update.warning) console.error(update.warning);
        }
        const result = await upgradeKnowledgeBase(directory);
        const scriptWarning = runningScriptWarning(result.path);
        if (scriptWarning) console.error(scriptWarning);
        console.error(`glin upgrade: refreshed ${result.path}`);
        if (result.refreshed.length > 0) {
          console.error(`glin upgrade: wrote ${result.refreshed.join(", ")}`);
        }
        try {
          if (statSync(join(result.path, ".pi")).isDirectory()) {
            console.error("glin: .pi/ is unused (Pi-era SYSTEM.md); you can remove it");
          }
        } catch {
          // No .pi directory.
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown upgrade error";
        console.error(`glin upgrade: ${message}`);
        process.exitCode = 1;
      }
    });
}

function reexecUpgrade(script: string, directory: string): void {
  const child = spawnSync(
    process.execPath,
    [...process.execArgv, script, "upgrade", "--skip-skill-update", directory],
    { stdio: "inherit" },
  );
  if (child.error) console.error(`glin upgrade: ${child.error.message}`);
  process.exit(child.status === null ? 1 : child.status);
}
