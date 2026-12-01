import type { Command } from "commander";
import { DEFAULT_EXTRACT_MODEL, finishExtract, prepareExtract, runExtract } from "../lib/extract.js";

export function registerExtractCommand(program: Command): void {
  const extract = program.command("extract").description("Extract an archive through a staged agent workflow");
  extract
    .command("prepare")
    .summary("Stage one archive and its output path for extraction")
    .description("Validate raw/<archive> and a sources/ output path, then stage input and job files in .glin/work/. Output must end in .md, or / to reuse a source whose raw names this archive, else derive a filename from the extracted H1 title. Prints JSON {workDir, input, kind, body, fields} with KB-relative paths. A fresh prepare clears the previous job for this archive.")
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<output>", "KB-relative source path ending in .md, or directory under sources/ ending in /")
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
    .description("Read job.json, body.md (leading H1), and fields.json (description, author, publication); build frontmatter, adopt images, and write the source. Directory outputs reuse a source whose raw names this archive, or a sanitized H1 filename. Refuses to overwrite a source from another archive. Prints JSON {output, adopted, deduplicated} with the final output path. Removes the job on success; keeps it on failure.")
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
    .summary("Prepare, extract with pi, and finish one archive")
    .description(`Run prepare, two tool-less pi --print calls (body, then fields), and finish. Output must end in .md, or / to reuse a source whose raw names this archive, else derive a filename from the extracted H1 title. Prints finish's JSON {output, adopted, deduplicated}. Default model: ${DEFAULT_EXTRACT_MODEL}.`)
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<output>", "KB-relative source path ending in .md, or directory under sources/ ending in /")
    .option("--model <provider/id>", "Model as provider/id")
    .action(async (archive: string, output: string, options: { model?: string }, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        console.log(JSON.stringify(await runExtract({ archive, output, model: options.model, baseDir })));
      } catch (error) {
        console.error(`glin extract run: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
}
