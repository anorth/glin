import type { Command } from "commander";
import { finishExtract, prepareExtract, runExtract } from "../lib/extract.js";

export function registerExtractCommand(program: Command): void {
  const extract = program.command("extract").description("Extract an archive through a staged agent workflow");
  extract
    .command("prepare")
    .summary("Stage one archive and its destination directory for extraction")
    .description("Validate raw/<archive> and a destination directory under sources/, then stage input and job files in .glin/work/. The destination is always a directory (trailing slash optional); .md paths are rejected. Finish reuses a source whose raw names this archive, otherwise names it from the extracted H1 title. Prints JSON {workDir, input, kind, body, fields} with KB-relative paths. A fresh prepare clears the previous job for this archive.")
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<directory>", "KB-relative destination directory under sources/ (trailing slash optional)")
    .action(async (archive: string, output: string, _options, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        const prepared = await prepareExtract({ archive, output, baseDir });
        const { workDir, input, kind, body, fields } = prepared;
        console.log(JSON.stringify({ workDir, input, kind, body, fields }));
      } catch (error) {
        console.error(`glin extract prepare: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
  extract
    .command("finish")
    .summary("Validate a staged job and write the source")
    .description("Read job.json, body.md (leading H1), and fields.json (description, author, publication); build frontmatter, adopt images, and write the source. Reuses a source whose raw names this archive, otherwise uses a sanitized H1 filename with numeric suffixes for occupied names. Prints JSON {output, adopted, deduplicated} with the final output path. Removes the job on success; keeps it on failure.")
    .argument("<workDir>", "KB-relative .glin/work/<id> directory returned by prepare")
    .action(async (workDir: string, _options, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        console.log(JSON.stringify(await finishExtract({ workDir, baseDir })));
      } catch (error) {
        console.error(`glin extract finish: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
  extract
    .command("run")
    .summary("Prepare, extract through a harness CLI, and finish one archive")
    .description("Run prepare, two harness calls (body, then fields), and finish. --cli runs a shell command from the KB root; each call receives the system prompt, a blank line, then framing/cues and input on stdin, and must return only the body or fields JSON on stdout. The command carries its own model. Without --cli, runs tool-less pi --print; --model is optional and otherwise Pi uses its own default. The destination is always a directory under sources/ (trailing slash optional); .md paths are rejected. Finish names from the H1 or reuses a source for this archive, adding numeric suffixes for occupied names. Prints finish's JSON {output, adopted, deduplicated}. Failed jobs remain in .glin/work/.")
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<directory>", "KB-relative destination directory under sources/ (trailing slash optional)")
    .option("--cli <command>", "Headless harness shell command (carries its own model)")
    .option("--model <provider/id>", "Model for the default Pi command only; cannot combine with --cli")
    .action(async (archive: string, output: string, options: { model?: string; cli?: string }, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        console.log(JSON.stringify(await runExtract({ archive, output, model: options.model, cli: options.cli, baseDir })));
      } catch (error) {
        console.error(`glin extract run: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
}
