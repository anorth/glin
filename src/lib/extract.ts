import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { link, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { adoptSourceAssets, findInvalidSourceImageRefs } from "./assets.js";
import { isConceptMarkdown } from "./concepts.js";
import { requireBaseDir } from "./kb.js";
import { parseFrontmatter } from "./frontmatter.js";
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
  kind: "html" | "pdf";
  body: string;
  fields: string;
};

export type ExtractFinished = {
  output: string;
  adopted: string[];
  deduplicated: string[];
};

/** Validate caller paths and inspect the fetched archive without interpreting it. */
export async function inspectExtractArchive(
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
  const directoryOutput = /[/\\]$/.test(output.trim());
  const outputRel = normalizedOutput + (directoryOutput ? "/" : "");
  if (!outputRel.startsWith("sources/")) {
    throw new Error(`Output path must be under sources/: ${outputRel}`);
  }
  if (!directoryOutput && !outputRel.endsWith(".md")) {
    throw new Error(`Output path must end in .md or /: ${outputRel}`);
  }
  const archivePath = resolveWithinKb(kbRoot, archiveRel);
  const outputPath = resolveWithinKb(kbRoot, outputRel);
  if (!archivePath || !outputPath) {
    throw new Error("Extraction path escapes KB root.");
  }
  const metaPath = join(archivePath, "meta.json");
  const hasHtml = existsSync(join(archivePath, "index.html"));
  const hasPdf = existsSync(join(archivePath, "document.pdf"));
  if (!existsSync(metaPath) || (!hasHtml && !hasPdf)) {
    throw new Error(`Archive incomplete or missing (need meta.json + index.html or document.pdf): ${archiveRel}`);
  }
  const meta: unknown = JSON.parse(await readFile(metaPath, "utf8"));
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) {
    throw new Error(`Invalid meta.json: ${archiveRel}`);
  }
  return {
    kbRoot, archiveRel, outputRel, archivePath,
    kind: hasHtml ? "html" : "pdf", meta,
  };
}

/** Stage raw HTML or the PDF's text layer; content selection belongs to the agent. */
export async function readExtractInput(archive: ExtractArchive): Promise<string> {
  if (archive.kind === "html") {
    return readFile(join(archive.archivePath, "index.html"), "utf8");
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
  const archiveId = relative(kbRoot, archive.archivePath).replaceAll("\\", "/");
  const hash = createHash("sha256").update(archiveId).digest("hex").slice(0, 16);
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
  return {
    workDir, input: inputPath, kind: archive.kind,
    body: `${workDir}/body.md`, fields: `${workDir}/fields.json`,
  };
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
  const job: unknown = JSON.parse(await readFile(join(workPath, "job.json"), "utf8"));
  if (
    !job || typeof job !== "object" || !("archive" in job) || !("output" in job)
    || typeof job.archive !== "string" || typeof job.output !== "string"
  ) {
    throw new Error("Invalid extraction job.json (need archive and output).");
  }
  const archive = await inspectExtractArchive(kbRoot, job.archive, job.output);
  const body = await readFile(join(workPath, "body.md"), "utf8");
  const fields = await readFile(join(workPath, "fields.json"), "utf8");
  const result = await writeExtractedSource(archive, body, fields);
  await rm(workPath, { recursive: true });
  return result;
}

/** Shared deterministic completion for the CLI protocol and the legacy Pi tool. */
export async function writeExtractedSource(
  archive: ExtractArchive,
  body: string,
  fieldsText: string,
): Promise<ExtractFinished> {
  const bodyMarkdown = body.trim();
  const title = leadingH1Title(bodyMarkdown);
  if (!title) {
    throw new Error("Extraction aborted: body must start with an ATX H1 title (# ...).");
  }
  const outputRel = archive.outputRel.endsWith("/")
    ? `${archive.outputRel}${titleFilename(title)}.md`
    : archive.outputRel;
  const outputPath = resolve(archive.kbRoot, outputRel);
  const fields = parseSummaryPayload(fieldsText);
  if (!fields) {
    throw new Error("Invalid fields JSON (need non-empty description, author, publication).");
  }
  const { meta } = archive;
  const sourceUrl = resolveSourceUrl(meta);
  if (!sourceUrl) {
    throw new Error("meta.json missing usable sourceUrl / finalUrl / canonicalUrl.");
  }
  const fetched = fetchedDate(meta.fetched);
  if (!fetched) {
    throw new Error("meta.json missing usable fetched timestamp.");
  }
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
    author: optionalMetaString(meta.author) ?? fields.author,
    publication: optionalMetaString(meta.publication) ?? fields.publication,
    resource: sourceUrl,
    fetched,
    description: fields.description,
  });
  await mkdir(dirname(outputPath), { recursive: true });
  const document = `${frontmatter}\n${adoption.markdown.trimStart()}`;
  const temporaryPath = join(dirname(outputPath), `.glin-extract-${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, document, { encoding: "utf8", flag: "wx" });
    try {
      // Claim the destination atomically with a complete file, even when archives finish in parallel.
      await link(temporaryPath, outputPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const { data } = parseFrontmatter(await readFile(outputPath, "utf8"));
      const existingArchive = typeof data.raw === "string" && normalizeKbRelative(data.raw);
      if (!existingArchive || resolveWithinKb(archive.kbRoot, existingArchive) !== archive.archivePath) {
        throw new Error(`Output already exists for a different or unknown archive: ${outputRel}`);
      }
      await rename(temporaryPath, outputPath);
    }
  } finally {
    await rm(temporaryPath, { force: true });
  }
  return { output: outputRel, adopted: adoption.adopted, deduplicated: adoption.deduplicated };
}

/** Keep a readable title, within a conservative UTF-8 filename length. */
function titleFilename(title: string): string {
  const chars = Array.from(title.replace(/[/\\:*?"<>|\p{Cc}]/gu, "").replace(/\s+/g, " ").trim());
  while (Buffer.byteLength(chars.join("")) > 200) chars.pop();
  const name = chars.join("").trim();
  if (!name || name === "." || name === "..") {
    throw new Error("Extraction aborted: H1 title has no usable filename characters.");
  }
  if (name.startsWith(".") || !isConceptMarkdown(`${name}.md`)) {
    throw new Error("Extraction aborted: H1 resolves to a reserved or hidden filename; supply an explicit source filename.");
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

/** First line of body must be an ATX H1; returns its title text. */
export function leadingH1Title(markdown: string): string | null {
  const match = markdown.trimStart().match(/^#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/);
  if (!match) return null;
  const title = match[1].replace(/\s+#+\s*$/, "").trim();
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

/** Normalize a caller path to a safe KB-relative form, or null if absolute/escaping. */
function normalizeKbRelative(p: string): string | null {
  const trimmed = p.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!trimmed || isAbsolute(trimmed)) {
    return null;
  }
  const segs = trimmed.split("/");
  if (segs.includes("..") || segs.includes("")) {
    return null;
  }
  return trimmed;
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
