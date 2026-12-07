import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve } from "node:path";
import { TextNode } from "node-html-parser";
import { adoptSourceAssets, findInvalidSourceImageRefs } from "./assets.js";
import { htmlToBlocks, serializeNodes, type HtmlBlocks } from "./convert.js";
import { isConceptMarkdown } from "./concepts.js";
import { parseFrontmatter } from "./frontmatter.js";
import { parseHtml, reduceHtmlForExtraction } from "./html.js";
import { requireBaseDir } from "./kb.js";
import { markdownText } from "./markdown.js";
import { SKILL_ROOT } from "./paths.js";
import { extractPdfText } from "./pdf.js";

/** Fields we read from meta.json for programmatic frontmatter. */
type ArchiveMeta = {
  sourceUrl?: unknown;
  finalUrl?: unknown;
  canonicalUrl?: unknown;
  fetched?: unknown;
  title?: unknown;
  author?: unknown;
  publication?: unknown;
};

type ExtractArchive = {
  kbRoot: string;
  archiveRel: string;
  outputRel: string;
  archivePath: string;
  kind: "html" | "pdf";
  meta: ArchiveMeta;
};

export type ExtractPrepared = {
  workDir: string;
  input: string;
  archive: string;
} & ({ kind: "html"; selection: string } | { kind: "pdf"; body: string; fields: string });

export type ExtractFinished = {
  output: string;
  adopted: string[];
  deduplicated: string[];
  gaps?: SelectionGap[];
};

export type MissingBlock = { tag: string; text: string };
export type SelectionGap = { block: number; text: string };

const TEXT_BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, figcaption, pre, dt, dd";

/** Find omissions between the first and last substantial matched HTML blocks. */
export function findMissingBlocks(reducedHtml: string, bodyMarkdown: string): MissingBlock[] {
  const words = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").match(/[\p{L}\p{N}]+/gu) ?? [];
  const bodyWords = words(new TextNode(markdownText(bodyMarkdown)).text);
  const body = ` ${bodyWords.join(" ")} `;
  const runs = new Set(bodyWords.slice(3).map((_, i) => bodyWords.slice(i, i + 4).join(" ")));
  const blocks = parseHtml(reducedHtml).querySelectorAll(TEXT_BLOCKS)
    .filter((element) => !element.querySelector(TEXT_BLOCKS))
    .map((element) => {
      const text = element.text.trim().replace(/\s+/g, " ");
      const blockWords = words(text);
      let matched = blockWords.length > 0 && body.includes(` ${blockWords.join(" ")} `);
      if (!matched && blockWords.length >= 4) {
        const blockRuns = blockWords.slice(3).map((_, i) => blockWords.slice(i, i + 4).join(" "));
        matched = blockRuns.filter((run) => runs.has(run)).length / blockRuns.length >= 0.8;
      }
      return { tag: element.localName, text, length: blockWords.length, matched };
    });
  const first = blocks.findIndex((block) => block.matched && block.length >= 5);
  const last = blocks.reduce((last, block, i) => block.matched && block.length >= 5 ? i : last, -1);
  if (first === -1) return [];
  return blocks.slice(first, last + 1)
    .filter((block) => !block.matched && block.length >= 8)
    .map(({ tag, text }) => ({ tag, text: text.length > 80 ? `${text.slice(0, 80)}…` : text }));
}

export type Selection = {
  keep: [number, number][];
  title: string;
  description: string;
  author: string | null;
  publication: string | null;
};

/** Validate the selected ranges, required article title and metadata. */
export function parseSelection(text: string, blockCount: number): Selection {
  const parsed = parseJsonText(stripJsonFences(text.trim()), "selection: invalid JSON");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("selection: expected an object");
  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.keep) || !obj.keep.length) throw new Error("selection: keep must be a non-empty array of ranges");
  let previous = 0;
  for (const range of obj.keep) {
    if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isInteger)) {
      throw new Error("selection: each range must be an integer pair");
    }
    const [a, b] = range;
    if (a < 1 || b > blockCount) throw new Error(`selection: range [${a}, ${b}] is out of bounds (1-${blockCount})`);
    if (a > b) throw new Error(`selection: range [${a}, ${b}] is reversed`);
    if (a <= previous) throw new Error(`selection: range [${a}, ${b}] is unordered or overlapping`);
    previous = b;
  }
  if (typeof obj.title !== "string" || !obj.title.trim() || /[\r\n]/.test(obj.title)) {
    throw new Error("selection: title must be a non-empty single-line string");
  }
  const fields = parseSummaryPayload(text);
  if (!fields) throw new Error("selection: invalid fields (need non-empty description)");
  return { keep: obj.keep as [number, number][], title: obj.title, ...fields };
}

/** Report substantial unkept blocks inside the selected span without blocking the source. */
function findSelectionGaps(selection: Selection, blocks: string[]): SelectionGap[] {
  const gaps: SelectionGap[] = [];
  for (let i = 1; i < selection.keep.length; i++) {
    const previousEnd = selection.keep[i - 1][1];
    const nextStart = selection.keep[i][0];
    for (let block = previousEnd + 1; block < nextStart; block++) {
      const text = markdownText(blocks[block - 1]).trim().replace(/\s+/g, " ");
      if ((text.match(/[\p{L}\p{N}]+/gu) ?? []).length < 8) continue;
      gaps.push({ block, text: text.length > 80 ? `${text.slice(0, 80)}…` : text });
    }
  }
  return gaps;
}

/** Serialize selected converted nodes as one document, preserving block boundaries. */
export function assembleSelection(selection: Selection, converted: HtmlBlocks): string {
  const kept = selection.keep.flatMap(([a, b]) => converted.blockNodes.slice(a - 1, b)).flat();
  const firstBlock = converted.blocks[selection.keep[0][0] - 1];
  const normalized = (text: string) => text.trim().replace(/\s+/g, " ");
  if (normalized(leadingH1Title(firstBlock) ?? "") !== normalized(selection.title)) {
    kept.unshift({ type: "heading", depth: 1, children: [{ type: "text", value: selection.title }] });
  }
  return serializeNodes(kept);
}

/** Audit existing sources without changing either sources or archives. */
export async function checkExtract(options: { sources: string[]; baseDir?: string }): Promise<
  ({ source: string; missing: MissingBlock[] } | { source: string; skipped: string })[]
> {
  const kbRoot = requireBaseDir(options.baseDir);
  return Promise.all(options.sources.map(async (source) => {
    const sourceRel = normalizeKbRelative(source);
    if (!sourceRel || !sourceRel.startsWith("sources/")) {
      throw new Error(`Invalid source path (must be KB-relative under sources/, no ..): ${source}`);
    }
    const { data, body } = parseFrontmatter(await readFile(join(kbRoot, sourceRel), "utf8"));
    if (data.raw === undefined || data.raw === null || data.raw === "") return { source, skipped: "No raw field" };
    const raw = typeof data.raw === "string" && normalizeKbRelative(data.raw);
    if (!raw || !raw.startsWith("raw/")) throw new Error(`Invalid raw path in ${source}: ${String(data.raw)}`);
    let html: string;
    try {
      html = await readFile(join(kbRoot, raw, "index.html"), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { source, skipped: existsSync(join(kbRoot, raw, "document.pdf")) ? "PDF archive" : "Missing HTML archive" };
    }
    return { source, missing: findMissingBlocks(reduceHtmlForExtraction(html), body) };
  }));
}

/** Validate caller paths and inspect the fetched archive without interpreting it. */
async function inspectExtractArchive(
  kbRoot: string,
  archive: string,
  output: string,
): Promise<ExtractArchive> {
  const archiveRel = normalizeKbRelative(archive);
  if (!archiveRel) {
    throw new Error(`Invalid archive path (must be KB-relative, no ..): ${archive}`);
  }
  if (!archiveRel.startsWith("raw/")) {
    throw new Error(`Archive path must be under raw/: ${archiveRel}`);
  }
  const normalizedOutput = normalizeKbRelative(output);
  if (!normalizedOutput) {
    throw new Error(`Invalid output path (must be KB-relative, no ..): ${output}`);
  }
  const outputRel = `${normalizedOutput}/`;
  if (normalizedOutput !== "sources" && !normalizedOutput.startsWith("sources/")) {
    throw new Error(`Output path must be under sources/: ${normalizedOutput}`);
  }
  if (/\.md$/i.test(normalizedOutput)) {
    throw new Error(`Output path must be a directory under sources/, not a .md file: ${normalizedOutput}`);
  }
  const archivePath = resolveWithinKb(kbRoot, archiveRel);
  const outputPath = resolveWithinKb(kbRoot, outputRel);
  if (!archivePath || !outputPath) {
    throw new Error("Extraction path escapes KB root.");
  }
  const metaPath = join(archivePath, "meta.json");
  const meta = await readJsonFile(
    metaPath,
    `meta.json not found in ${archiveRel}`,
    `meta.json in ${archiveRel} is not valid JSON.`,
  );
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    throw new Error(`meta.json in ${archiveRel} is not a JSON object.`);
  }
  requireArchiveMeta(meta as ArchiveMeta, archiveRel);
  const hasHtml = existsSync(join(archivePath, "index.html"));
  const hasPdf = existsSync(join(archivePath, "document.pdf"));
  if (!hasHtml && !hasPdf) {
    throw new Error(`Archive incomplete (need index.html or document.pdf): ${archiveRel}`);
  }
  return {
    kbRoot, archiveRel, outputRel, archivePath,
    kind: hasHtml ? "html" : "pdf", meta: meta as ArchiveMeta,
  };
}

/** Stage reduced HTML or the PDF's text layer; content selection belongs to the agent. */
async function readExtractInput(archive: ExtractArchive): Promise<string> {
  if (archive.kind === "html") {
    return reduceHtmlForExtraction(await readFile(join(archive.archivePath, "index.html"), "utf8"));
  }
  const text = await extractPdfText(new Uint8Array(await readFile(join(archive.archivePath, "document.pdf"))));
  if (!text) {
    throw new Error(`PDF text extraction produced no text: ${archive.archiveRel}/document.pdf`);
  }
  return text;
}

/** A fresh prepare replaces the previous job for this archive, including agent output. */
export async function prepareExtract(options: {
  archive: string;
  output: string;
  baseDir?: string;
}): Promise<ExtractPrepared> {
  const kbRoot = requireBaseDir(options.baseDir);
  const archive = await inspectExtractArchive(kbRoot, options.archive, options.output);
  const input = await readExtractInput(archive);
  const hash = createHash("sha256").update(archive.archiveRel).digest("hex").slice(0, 16);
  const slug = basename(archive.archivePath).replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 40);
  const workDir = `.glin/work/${slug}-${hash}`;
  const workPath = join(kbRoot, workDir);
  const inputPath = `${workDir}/input.${archive.kind === "html" ? "html" : "txt"}`;
  await rm(workPath, { recursive: true, force: true });
  await mkdir(workPath, { recursive: true });
  await writeFile(
    join(workPath, "job.json"),
    JSON.stringify({ archive: archive.archiveRel, output: archive.outputRel }),
  );
  await writeFile(join(kbRoot, inputPath), input);
  if (archive.kind === "html") {
    const { title, blocks } = htmlToBlocks(input);
    const framed = [...(title ? [`Document title: ${title}`] : []),
      ...blocks.map((block, i) => `[BLOCK ${i + 1}]\n${block}`)].join("\n\n");
    await writeFile(join(workPath, "blocks.md"), framed);
    return { workDir, input: `${workDir}/blocks.md`, kind: "html",
      selection: `${workDir}/selection.json`, archive: archive.archiveRel };
  }
  return { workDir, input: inputPath, kind: "pdf", body: `${workDir}/body.md`,
    fields: `${workDir}/fields.json`, archive: archive.archiveRel };
}

/** Finish one staged job. Failed jobs stay on disk for inspection and retry. */
export async function finishExtract(options: {
  workDir: string;
  baseDir?: string;
}): Promise<ExtractFinished> {
  const kbRoot = requireBaseDir(options.baseDir);
  const normalized = normalizeKbRelative(options.workDir);
  const workPath = normalized && resolveWithinKb(kbRoot, normalized);
  if (!workPath || !/^\.glin\/work\/[^/]+$/.test(relative(kbRoot, workPath).replaceAll("\\", "/"))) {
    throw new Error(`Work directory must be a KB-relative .glin/work/<id> path: ${options.workDir}`);
  }
  const workRel = relative(kbRoot, workPath).replaceAll("\\", "/");
  const jobText = await readTextFile(
    join(workPath, "job.json"),
    `job.json not found in ${workRel}; prepare this archive again`,
  );
  const job = parseJsonText(jobText, `job.json in ${workRel} is not valid JSON.`);
  if (
    !job || typeof job !== "object" || !("archive" in job) || !("output" in job)
    || typeof job.archive !== "string" || typeof job.output !== "string"
  ) {
    throw new Error(`Invalid extraction job.json in ${workRel} (need archive and output).`);
  }
  const archive = await inspectExtractArchive(kbRoot, job.archive, job.output);
  let body: string;
  let fieldsText: string;
  let gaps: SelectionGap[] = [];
  if (archive.kind === "html") {
    const html = await readFile(join(workPath, "input.html"), "utf8");
    const converted = htmlToBlocks(html);
    fieldsText = await readTextFile(join(workPath, "selection.json"),
      `selection.json not found in ${workRel}; write it before finish`);
    const selection = parseSelection(fieldsText, converted.blocks.length);
    body = assembleSelection(selection, converted);
    gaps = findSelectionGaps(selection, converted.blocks);
  } else {
    body = await readTextFile(join(workPath, "body.md"), `body.md not found in ${workRel}; write it before finish`);
    fieldsText = await readTextFile(join(workPath, "fields.json"), `fields.json not found in ${workRel}; write it before finish`);
    assertFieldsJson(fieldsText, `fields.json in ${workRel} is not valid JSON.`);
  }
  const result = await writeExtractedSource(archive, body, fieldsText);
  await rm(workPath, { recursive: true });
  return archive.kind === "html" ? { ...result, gaps } : result;
}

/**
 * CLI driver: prepare, HTML selection or PDF body and summary calls, finish.
 * A failed call leaves the work directory in place.
 */
export async function runExtract(options: {
  archive: string;
  output: string;
  model?: string;
  cli?: string;
  baseDir?: string;
  log?: (message: string) => void;
}): Promise<ExtractFinished> {
  if (options.cli !== undefined && options.model !== undefined) {
    throw new Error("--model applies only to the default Pi command; --cli carries its own model.");
  }
  if (options.cli !== undefined && !options.cli.trim()) throw new Error("--cli must not be empty.");
  const model = options.model?.trim();
  const command = options.cli === undefined ? "pi" : "CLI";
  const kbRoot = requireBaseDir(options.baseDir);
  const prepared = await prepareExtract({ archive: options.archive, output: options.output, baseDir: kbRoot });
  try {
    const input = await readFile(join(kbRoot, prepared.input), "utf8");
    if (prepared.kind === "html") {
      const systemPrompt = await readFile(join(SKILL_ROOT, "prompts", "select-html.md"), "utf8");
      const converted = htmlToBlocks(await readFile(join(kbRoot, prepared.workDir, "input.html"), "utf8"));
      const stdin = [`<file name="${prepared.input}">`, input, "</file>", "",
        "Return only the selection JSON object (no preamble, no commentary)."].join("\n");
      let firstReply = "";
      let gaps: SelectionGap[] = [];
      for (let attempt = 0; attempt < 2; attempt++) {
        const reply = await harnessPrint({ model, cli: options.cli, cwd: kbRoot, systemPrompt, stdin });
        await writeFile(join(kbRoot, prepared.selection), reply);
        try {
          const selection = parseSelection(reply, converted.blocks.length);
          assembleSelection(selection, converted);
          firstReply = reply;
          gaps = findSelectionGaps(selection, converted.blocks);
          break;
        } catch (error) {
          if (attempt === 1) throw error;
        }
      }
      // Interior gaps are often article text skipped after an embedded card. Ask once for a whole reselection,
      // not a list of blocks to restore, so short headings come back with their section.
      if (gaps.length) {
        let refinedReply: string | undefined;
        try {
          const secondInput = [stdin, "", "Previous selection JSON:", firstReply, "", "Skipped blocks:",
            ...gaps.map((gap) => `[BLOCK ${gap.block}] ${gap.text}`), "",
            "These blocks inside the article were skipped. Article text often continues after embedded cards, images and promotions. Check each one and its section, and return the final selection JSON, dropping only chrome or promotion."].join("\n");
          const reply = await harnessPrint({ model, cli: options.cli, cwd: kbRoot, systemPrompt, stdin: secondInput });
          assembleSelection(parseSelection(reply, converted.blocks.length), converted);
          refinedReply = reply;
        } catch (error) {
          // A failed second look must not discard the valid first selection.
          const reason = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ");
          options.log?.(`second look rejected (${reason}); kept the first selection`);
        }
        if (refinedReply !== undefined) await writeFile(join(kbRoot, prepared.selection), refinedReply);
      }
      return await finishExtract({ workDir: prepared.workDir, baseDir: kbRoot });
    }
    const extractPrompt = await readFile(join(SKILL_ROOT, "prompts", "extract-pdf.md"), "utf8");
    const body = (await harnessPrint({
      model,
      cli: options.cli,
      cwd: kbRoot,
      systemPrompt: extractPrompt,
      stdin: [
        `<file name="${prepared.archive}/document.pdf.txt">`,
        input,
        "</file>",
        "",
        `Extract the main content of this PDF into faithful markdown.`,
        "Return only the markdown body (no frontmatter, no preamble, no fences). Start with an H1 title.",
      ].join("\n"),
    })).trim();
    if (!body) {
      throw new Error(`${command} returned an empty extraction.`);
    }
    if (!leadingH1Title(body)) {
      const preview = body.length > 200 ? `${body.slice(0, 200)}…` : body;
      throw new Error(`${command} extraction has no leading H1. Model reply: ${preview}`);
    }
    await writeFile(join(kbRoot, prepared.body), body);
    const summaryPrompt = await readFile(join(SKILL_ROOT, "prompts", "summary.md"), "utf8");
    const fields = await harnessPrint({
      model,
      cli: options.cli,
      cwd: kbRoot,
      systemPrompt: summaryPrompt,
      stdin: [
        "Extract navigation metadata for the following article:",
        "Reply with a single JSON object only — no markdown fences, no preamble, no commentary.",
        "",
        body,
      ].join("\n"),
    });
    if (!fields.trim()) {
      throw new Error(`${command} returned an empty summary.`);
    }
    await writeFile(join(kbRoot, prepared.fields), fields);
    return await finishExtract({ workDir: prepared.workDir, baseDir: kbRoot });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Own line: do not mend this onto a multi-line CLI error.
    throw new Error(`${message}\nWork directory kept at ${prepared.workDir}.`);
  }
}

/** Pi colors its stderr. The ESC is built at runtime so the source stays lint-clean. */
function stripAnsi(text: string): string {
  const esc = String.fromCharCode(27);
  return text.replace(new RegExp(`${esc}\\[[0-?]*[ -/]*[@-~]`, "g"), "");
}

/** Custom commands receive the content rules before the framed input on stdin. */
function harnessPrint(options: { cli?: string; model?: string; systemPrompt: string; stdin: string; cwd: string }): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const command = options.cli === undefined ? "pi" : "CLI";
    const args = [
      "--print",
      "--no-tools",
      "--no-session",
      "--no-context-files",
      "--no-skills",
      "--no-extensions",
      "--system-prompt",
      options.systemPrompt,
      // An empty value skips ~/.pi and project APPEND_SYSTEM.md. Omitting the flag makes Pi load them.
      "--append-system-prompt",
      "",
    ];
    if (options.model) args.push("--model", options.model);
    const child = options.cli === undefined
      ? spawn("pi", args, { cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"] })
      : spawn(options.cli, { shell: true, cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => {
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      fail(new Error(missing ? `${command} is not installed or not on PATH.` : `${command} failed to start: ${error.message}`));
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolvePromise(Buffer.concat(stdout).toString("utf8"));
        return;
      }
      const text = stripAnsi(Buffer.concat(stderr).toString("utf8")).trim();
      const detail = text.length > 500 ? `${text.slice(0, 500)}…` : text;
      const status = signal ? `${command} killed by ${signal}` : `${command} exited ${code}`;
      reject(new Error(detail ? `${status}: ${detail}` : `${status}.`));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(options.cli === undefined ? options.stdin : `${options.systemPrompt.trimEnd()}\n\n${options.stdin}`);
  });
}

/** Build and write the source from body text and fields JSON. */
async function writeExtractedSource(
  archive: ExtractArchive,
  body: string,
  fieldsText: string,
): Promise<ExtractFinished> {
  const bodyMarkdown = body.trim();
  const title = leadingH1Title(bodyMarkdown);
  if (!title) {
    throw new Error("Extraction aborted: body must start with an ATX H1 title (# ...).");
  }
  const initialOutputRel = await directoryOutputRel(archive, title);
  const fields = parseSummaryPayload(fieldsText);
  if (!fields) {
    throw new Error("Invalid fields JSON (need non-empty description, author, publication).");
  }
  const { sourceUrl, fetched } = requireArchiveMeta(archive.meta, archive.archiveRel);
  const adoption = await adoptSourceAssets({
    markdown: bodyMarkdown,
    archivePath: archive.archivePath,
    kbRoot: archive.kbRoot,
  });
  const invalidRefs = findInvalidSourceImageRefs(adoption.markdown, archive.kbRoot);
  if (adoption.errors.length > 0 || invalidRefs.length > 0) {
    const parts = ["Extraction aborted: asset adoption failed."];
    if (adoption.errors.length > 0) {
      parts.push(`Errors:\n- ${adoption.errors.join("\n- ")}`);
    }
    if (invalidRefs.length > 0) {
      parts.push(`Invalid image refs (need /assets/<file> on disk, or data:/blob:):\n- ${invalidRefs.join("\n- ")}`);
    }
    throw new Error(parts.join("\n"));
  }
  const frontmatter = buildSourceFrontmatter({
    type: archive.kind === "pdf" ? "Paper" : "Article",
    archiveRel: archive.archiveRel,
    title,
    author: optionalMetaString(archive.meta.author) ?? fields.author,
    publication: optionalMetaString(archive.meta.publication) ?? fields.publication,
    resource: sourceUrl,
    fetched,
    description: fields.description,
  });
  const document = `${frontmatter}\n${adoption.markdown.trimStart()}`;
  await mkdir(resolve(archive.kbRoot, archive.outputRel), { recursive: true });
  for (let suffix = 1; ; suffix++) {
    const outputRel = suffix === 1
      ? initialOutputRel
      : `${initialOutputRel.slice(0, -3)} ${suffix}.md`;
    const outputPath = resolve(archive.kbRoot, outputRel);
    try {
      // Exclusive create prevents parallel extractions from losing a source.
      await writeFile(outputPath, document, { encoding: "utf8", flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (!await sourceMatchesArchive(archive, outputPath)) continue;
      await writeFile(outputPath, document, { encoding: "utf8" });
    }
    return { output: outputRel, adopted: adoption.adopted, deduplicated: adoption.deduplicated };
  }
}

/** Reuse an existing source for this archive; otherwise name the file from the H1. */
async function directoryOutputRel(archive: ExtractArchive, title: string): Promise<string> {
  const dirPath = resolve(archive.kbRoot, archive.outputRel);
  const matches: string[] = [];
  if (existsSync(dirPath)) {
    for (const entry of await readdir(dirPath, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const { data } = parseFrontmatter(await readFile(join(dirPath, entry.name), "utf8"));
      if (rawMatchesArchive(archive, data.raw)) matches.push(entry.name);
    }
  }
  if (matches.length > 1) {
    matches.sort();
    throw new Error(
      `Extraction aborted: several sources in ${archive.outputRel} already name this archive: ${matches.join(", ")}. Remove the extra source file before re-extracting.`,
    );
  }
  if (matches.length === 1) {
    return `${archive.outputRel}${matches[0]}`;
  }
  return `${archive.outputRel}${titleFilename(title)}.md`;
}

/** Only a source belonging to this archive may be replaced. */
async function sourceMatchesArchive(archive: ExtractArchive, outputPath: string): Promise<boolean> {
  let existing: string;
  try {
    existing = await readFile(outputPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  const { data } = parseFrontmatter(existing);
  return rawMatchesArchive(archive, data.raw);
}

function rawMatchesArchive(archive: ExtractArchive, raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const existing = normalizeKbRelative(raw);
  return !!existing && resolveWithinKb(archive.kbRoot, existing) === archive.archivePath;
}

/** Keep a readable title, within a conservative UTF-8 filename length. */
function titleFilename(title: string): string {
  const cleaned = title
    .replace(/[/\\:*?"<>|\p{Cc}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/u, "")
    .trim();
  const chars = Array.from(cleaned);
  while (Buffer.byteLength(chars.join("")) > 200) chars.pop();
  const name = chars.join("").replace(/[.\s]+$/u, "").trim();
  if (!name || name === "." || name === "..") {
    throw new Error("Extraction aborted: H1 title has no usable filename characters.");
  }
  if (name.startsWith(".") || !isConceptMarkdown(`${name}.md`)) {
    throw new Error("Extraction aborted: H1 resolves to a reserved or hidden filename.");
  }
  return name;
}

/** Build source-node YAML frontmatter from deterministic fields + description. */
function buildSourceFrontmatter(fields: {
  type: "Article" | "Paper";
  archiveRel: string;
  title: string;
  author: string | null;
  publication: string | null;
  resource: string;
  fetched: string;
  description: string;
}): string {
  const lines = [
    "---",
    `type: ${fields.type}`,
    `title: ${yamlScalar(fields.title)}`,
  ];
  if (fields.author) {
    lines.push(`author: ${yamlScalar(fields.author)}`);
  }
  if (fields.publication) {
    lines.push(`publication: ${yamlScalar(fields.publication)}`);
  }
  lines.push(
    `resource: ${yamlScalar(fields.resource)}`,
    `fetched: ${yamlScalar(fields.fetched)}`,
    `raw: ${yamlScalar(`${fields.archiveRel}/`)}`,
    `description: ${yamlScalar(fields.description)}`,
    "---",
    "",
  );
  return lines.join("\n");
}

/** Double-quote YAML scalars via JSON encoding (always safe). */
function yamlScalar(value: string): string {
  return JSON.stringify(value);
}

/** Prefer canonicalUrl, then finalUrl, then sourceUrl. Usable URL and fetched date are required. */
function requireArchiveMeta(meta: ArchiveMeta, archiveRel: string): { sourceUrl: string; fetched: string } {
  const sourceUrl = resolveSourceUrl(meta);
  if (!sourceUrl) {
    throw new Error(`meta.json missing usable sourceUrl / finalUrl / canonicalUrl (${archiveRel}/meta.json).`);
  }
  const fetched = fetchedDate(meta.fetched);
  if (!fetched) {
    throw new Error(`meta.json missing usable fetched timestamp (${archiveRel}/meta.json).`);
  }
  return { sourceUrl, fetched };
}

/** Prefer canonicalUrl, then finalUrl, then sourceUrl. */
function resolveSourceUrl(meta: ArchiveMeta): string | null {
  return (
    optionalMetaString(meta.canonicalUrl) ??
    optionalMetaString(meta.finalUrl) ??
    optionalMetaString(meta.sourceUrl)
  );
}

/** YYYY-MM-DD from an ISO (or already-date) fetched string. */
function fetchedDate(value: unknown): string | null {
  const raw = optionalMetaString(value);
  if (!raw) return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/** Non-empty string from a meta field, else null. */
function optionalMetaString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** First line of body must be an ATX H1; metadata and filenames use its visible text. */
function leadingH1Title(markdown: string): string | null {
  const match = markdown.trimStart().match(/^#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/);
  if (!match) return null;
  const title = markdownText(match[1].replace(/\s+#+\s*$/, "")).trim();
  return title.length > 0 ? title : null;
}

/** Parse summary-model JSON into description + optional author/publication. */
function parseSummaryPayload(text: string): {
  description: string;
  author: string | null;
  publication: string | null;
} | null {
  const raw = stripJsonFences(text.trim());
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  const description = normalizeDescription(
    typeof obj.description === "string" ? obj.description : "",
  );
  if (!description) {
    return null;
  }
  return {
    description,
    author: optionalInferredString(obj.author),
    publication: optionalInferredString(obj.publication),
  };
}

/** Allow null / missing / blank; reject non-strings and bare http(s) URLs. */
function optionalInferredString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/** Reject unparsable fields, including optional ```json fences. Schema checks happen later. */
function assertFieldsJson(text: string, invalidMessage: string): void {
  try {
    JSON.parse(stripJsonFences(text.trim()));
  } catch {
    throw new Error(invalidMessage);
  }
}

/** Strip optional ``` / ```json fences around model JSON. */
function stripJsonFences(text: string): string {
  const fenced = text.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
  return fenced ? fenced[1].trim() : text;
}

/** Collapse description prose to a single plain-text paragraph. */
function normalizeDescription(text: string): string {
  return text
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function readTextFile(path: string, missingMessage: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error(missingMessage);
    throw error;
  }
}

async function readJsonFile(path: string, missingMessage: string, invalidMessage: string): Promise<unknown> {
  return parseJsonText(await readTextFile(path, missingMessage), invalidMessage);
}

function parseJsonText(text: string, invalidMessage: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(invalidMessage);
  }
}

/** Normalize a caller path to a safe KB-relative form, or null if absolute/escaping. */
function normalizeKbRelative(p: string): string | null {
  const trimmed = p.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!trimmed || isAbsolute(trimmed)) {
    return null;
  }
  // Drop "." segments so "raw/a/./b" is the same archive as "raw/a/b". Keep names like ".secret.md".
  const segs = trimmed.split("/").filter((seg) => seg !== ".");
  if (segs.length === 0 || segs.includes("..") || segs.includes("")) {
    return null;
  }
  return segs.join("/");
}

/** Resolve relPath under kbRoot; null if the result would escape the KB. */
function resolveWithinKb(kbRoot: string, relPath: string): string | null {
  const resolved = resolve(kbRoot, relPath);
  const rel = relative(kbRoot, resolved);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return null;
  }
  return resolved;
}
