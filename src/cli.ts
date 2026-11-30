#!/usr/bin/env node

import { Command } from "commander";
import pkg from "../package.json" with { type: "json" };
import { registerExtractCommand } from "./commands/extract.js";
import { registerFetchCommand } from "./commands/fetch.js";
import { registerInitCommand } from "./commands/init.js";
import { registerReadCommand } from "./commands/read.js";
import { registerReindexCommand } from "./commands/reindex.js";
import { registerSearchCommand } from "./commands/search.js";
import { registerWebSearchCommand } from "./commands/web-search.js";
import { registerUpgradeCommand } from "./commands/upgrade.js";

const program = new Command();

program
  .name("glin")
  .description("Build local, LLM-curated knowledge bases")
  .version(pkg.version)
  .option(
    "-b, --base-dir <dir>",
    "Knowledge base root containing raw/ (default: current working directory)",
  );

registerExtractCommand(program);
registerFetchCommand(program);
registerReadCommand(program);
registerWebSearchCommand(program);
registerSearchCommand(program);
registerReindexCommand(program);
registerInitCommand(program);
registerUpgradeCommand(program);

program.parse();
