import type { Command } from "commander";
import { checkExtract, finishExtract, prepareExtract, runExtract } from "../lib/extract.js";

export function registerExtractCommand(program: Command): void {
  const extract = program.command("extract").description("Extract an archive through a staged agent workflow");
  extract
    .command("prepare")
    .summary("Stage one archive and its destination directory for extraction")
    .description("Validate raw/<archive> and a destination directory under sources/, then stage input and job files in .glin/work/. The destination is always a directory (trailing slash optional); .md paths are rejected. Finish reuses a source whose raw names this archive, otherwise names it from the extracted H1 title. Prints JSON {workDir, input, kind, selection, archive} for HTML or {workDir, input, kind, body, fields} for PDF with KB-relative paths. A fresh prepare clears the previous job for this archive.")
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<directory>", "KB-relative destination directory under sources/ (trailing slash optional)")
    .action(async (archive: string, output: string, _options, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        const prepared = await prepareExtract({ archive, output, baseDir });
        if (prepared.kind === "html") console.log(JSON.stringify(prepared));
        else {
          const { workDir, input, kind, body, fields } = prepared;
          console.log(JSON.stringify({ workDir, input, kind, body, fields }));
        }
      } catch (error) {
        console.error(`glin extract prepare: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
  extract
    .command("finish")
    .summary("Validate a staged job and write the source")
    .description("Read job.json and selection.json for HTML, reconverting input.html to serialize selected nodes as one document (blocks.md is never read); for PDF read body.md (leading H1) and fields.json. Build frontmatter, adopt images, and write the source. HTML jobs always write and report gaps: [{block, text}] for unkept converted blocks with at least 8 words between the first and last kept block. PDF jobs are unchanged. Reuses a source whose raw names this archive, otherwise uses a sanitized plain-text H1 filename with numeric suffixes for occupied names. Prints JSON {output, adopted, deduplicated, gaps} for HTML or {output, adopted, deduplicated} for PDF. Removes the job on success; keeps it on failure.")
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
    .command("check")
    .summary("Audit existing sources for missing HTML text blocks")
    .description("Read each source's raw frontmatter path, reduce the archived HTML, and check for missing blocks inside the matched article span. Writes nothing. Prints a JSON array of {source, missing: [{tag, text}]} or {source, skipped: reason} for PDF archives, absent raw fields, or missing archives. Flagged blocks exit 0; bad paths and unreadable files exit nonzero.")
    .argument("<source.md...>", "KB-relative source paths under sources/")
    .action(async (sources: string[], _options, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        console.log(JSON.stringify(await checkExtract({ sources, baseDir })));
      } catch (error) {
        console.error(`glin extract check: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
  extract
    .command("run")
    .summary("Prepare, extract through a harness CLI, and finish one archive")
    .description("Run prepare, HTML selection or two PDF calls (body, then fields), and finish. Invalid HTML selections retry once with the same input. If the first valid selection has gaps, one second-look call may replace it; a failed or invalid reply keeps the first selection and is noted on stderr. HTML gaps are reported as gaps: [{block, text}] in the JSON result and do not prevent writing. --cli runs a shell command from the KB root; each call receives the system prompt, a blank line, then framing/cues and input on stdin, and must return only selection JSON for HTML, or body then fields JSON for PDF on stdout. The command carries its own model. Without --cli, runs tool-less pi --print; --model is optional and otherwise Pi uses its own default. The destination is always a directory under sources/ (trailing slash optional); .md paths are rejected. Finish names from the H1 or reuses a source for this archive, adding numeric suffixes for occupied names. Prints finish's JSON, including gaps for HTML. Failed jobs remain in .glin/work/.")
    .argument("<archive>", "KB-relative archive directory under raw/")
    .argument("<directory>", "KB-relative destination directory under sources/ (trailing slash optional)")
    .option("--cli <command>", "Headless harness shell command (carries its own model)")
    .option("--model <provider/id>", "Model for the default Pi command only; cannot combine with --cli")
    .action(async (archive: string, output: string, options: { model?: string; cli?: string }, command) => {
      try {
        const { baseDir } = command.optsWithGlobals() as { baseDir?: string };
        const log = (message: string) => console.error(`glin extract run: ${message}`);
        console.log(JSON.stringify(await runExtract({ archive, output, model: options.model, cli: options.cli, baseDir, log })));
      } catch (error) {
        console.error(`glin extract run: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    });
}
