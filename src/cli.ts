#!/usr/bin/env node

import { Command } from "commander";
import { registerExtractCommand } from "./commands/extract.js";
import { registerFetchCommand } from "./commands/fetch.js";
import { registerInitCommand } from "./commands/init.js";
import { registerReadCommand } from "./commands/read.js";
import { registerReindexCommand } from "./commands/reindex.js";
import { registerSearchCommand } from "./commands/search.js";
import { registerWebSearchCommand } from "./commands/web-search.js";
import { registerUpgradeCommand } from "./commands/upgrade.js";
import { checkStamp, resolveBaseDir } from "./lib/kb.js";
import { GLIN_VERSION } from "./lib/version.js";

const program = new Command();

program
  .name("glin")
  .description("Build local, LLM-curated knowledge bases")
  .version(GLIN_VERSION)
  .option(
    "-b, --base-dir <dir>",
    "Knowledge base root containing raw/ (default: current working directory)",
  )
  .hook("preAction", (_thisCommand, actionCommand) => {
    const name = actionCommand.name();
    if (name === "init" || name === "upgrade") return;
    const { baseDir } = actionCommand.optsWithGlobals() as { baseDir?: string };
    const message = checkStamp(resolveBaseDir(baseDir));
    if (message) console.error(message);
  });

registerExtractCommand(program);
registerFetchCommand(program);
registerReadCommand(program);
registerWebSearchCommand(program);
registerSearchCommand(program);
registerReindexCommand(program);
registerInitCommand(program);
registerUpgradeCommand(program);

program.parse();
