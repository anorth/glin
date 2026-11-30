import type { Command } from "commander";
import { finishExtract, prepareExtract } from "../lib/extract.js";

export function registerExtractCommand(program: Command): void {
  const extract = program.command("extract").description("Extract an archive through a staged agent workflow");
  extract
    .command("prepare")
    .description("Validate raw/<archive> and a sources/ output path, then stage input and job files in .glin/work/. Output must end in .md, or / to derive a filename from the extracted H1 title. Prints JSON {workDir, input, kind, body, fields} with KB-relative paths. A fresh prepare clears the previous job for this archive.")
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<output>", "KB-relative source path ending in .md, or directory under sources/ ending in /")
    .action(async (archive: string, output: string, _options, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        console.log(JSON.stringify(await prepareExtract({ archive, output, baseDir })));
      } catch (error) {
        console.error(`glin extract prepare: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
  extract
    .command("finish")
    .description("Read job.json, body.md (leading H1), and fields.json (description, author, publication); build frontmatter, adopt images, and write the source. Directory outputs use a sanitized H1 filename. Refuses to overwrite a source from another archive. Prints JSON {output, adopted, deduplicated} with the final output path. Removes the job on success; keeps it on failure.")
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
}
