import { existsSync } from "node:fs";
import { chmod, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerExtractCommand } from "../commands/extract.js";
import { finishExtract, prepareExtract, type ExtractPrepared } from "./extract.js";
import { BEGIN_GLIN, END_GLIN } from "./kb.js";
import { SKILL_ROOT } from "./paths.js";

const ARCHIVE = "raw/example.com/blog-my-post";
const OUTPUT = "sources/example.com/My Post.md";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64",
);
const PNG_HASH = "c414cd0e204de974";
const HTML = "<html><body><h1>Hi</h1><p>Body</p></body></html>";
const FIELDS = { description: "A short navigation description.", author: null, publication: null };
let kbRoot: string;

afterEach(async () => {
  if (kbRoot) await rm(kbRoot, { recursive: true, force: true });
});

async function setup(options: { pdf?: boolean; author?: string; publication?: string } = {}): Promise<void> {
  kbRoot = await mkdtemp(join(tmpdir(), "glin-extract-test-"));
  const archivePath = join(kbRoot, ARCHIVE);
  await mkdir(join(archivePath, "images"), { recursive: true });
  await writeFile(join(archivePath, "meta.json"), JSON.stringify({
    sourceUrl: "https://example.com/blog/my-post",
    finalUrl: "https://example.com/blog/my-post/",
    canonicalUrl: "https://example.com/canonical",
    fetched: "2026-07-14T12:00:00.000Z",
    title: "Meta Title | Example",
    author: options.author,
    publication: options.publication,
  }));
  await writeFile(join(archivePath, options.pdf ? "document.pdf" : "index.html"), options.pdf ? MINIMAL_PDF : HTML);
  await writeFile(join(archivePath, "images", "chart.png"), PNG);
}

async function writeMiddle(job: ExtractPrepared, body = "# My Post\n\nParagraph.", fields: unknown = FIELDS) {
  await writeFile(join(kbRoot, job.body), body);
  await writeFile(join(kbRoot, job.fields), JSON.stringify(fields));
}

function prepare(output = OUTPUT) {
  return prepareExtract({ archive: ARCHIVE, output, baseDir: kbRoot });
}
function finish(job: ExtractPrepared) {
  return finishExtract({ workDir: job.workDir, baseDir: kbRoot });
}

describe("extraction protocol", () => {
  it("HTML parity and assets", async () => {
    await setup({ author: "Ada Lovelace", publication: "Example Journal" });
    const job = await prepare();
    expect(job.kind).toBe("html");
    expect(await readFile(join(kbRoot, job.input), "utf8")).toBe(HTML);
    await writeMiddle(job, "# My Post\n\n![chart](images/chart.png)\n\nParagraph.", {
      description: "  A short\n navigation description.  ", author: "Wrong Author", publication: "Wrong Pub",
    });
    expect(await finish(job)).toEqual({ output: OUTPUT, adopted: [`${PNG_HASH}.png`], deduplicated: [] });
    const document = await readFile(join(kbRoot, OUTPUT), "utf8");
    // Frozen output of the extension's frontmatter rules, independent of the new builder.
    expect(document.split("\n# My Post")[0]).toBe([
      "---", "type: Article", 'title: "My Post"', 'author: "Ada Lovelace"', 'publication: "Example Journal"',
      'resource: "https://example.com/canonical"', 'fetched: "2026-07-14"', `raw: "${ARCHIVE}/"`,
      'description: "A short navigation description."', "---", "",
    ].join("\n"));
    expect(document).toContain(`![chart](/assets/${PNG_HASH}.png)`);
    expect(await readFile(join(kbRoot, "assets", `${PNG_HASH}.png`))).toEqual(PNG);
    expect(existsSync(join(kbRoot, job.workDir))).toBe(false);

    const again = await prepare();
    await writeMiddle(again, "# My Post\n\n![chart](images/chart.png)");
    expect(await finish(again)).toEqual({ output: OUTPUT, adopted: [], deduplicated: [`${PNG_HASH}.png`] });
  });

  it("PDF parity", async () => {
    await setup({ pdf: true });
    const job = await prepare();
    expect(job.kind).toBe("pdf");
    expect(job.input).toMatch(/input\.txt$/);
    expect(await readFile(join(kbRoot, job.input), "utf8")).toBe("Hello");
    await writeMiddle(job, "# Hello Paper\n\nHello from the PDF.");
    await finish(job);
    expect(await readFile(join(kbRoot, OUTPUT), "utf8")).toBe([
      "---", "type: Paper", 'title: "Hello Paper"', 'resource: "https://example.com/canonical"',
      'fetched: "2026-07-14"', `raw: "${ARCHIVE}/"`, 'description: "A short navigation description."', "---", "",
      "# Hello Paper", "", "Hello from the PDF.",
    ].join("\n"));
  });

  it.each(["sources/", "sources/example.com/"])("title filename: %s", async (directory) => {
    await setup();
    const job = await prepare(directory);
    await writeMiddle(job, '# A / readable\\ title: with *unsafe? "characters" <and> | spaces\t here\n\nBody.');
    const output = `${directory}A readable title with unsafe characters and spaces here.md`;
    expect((await finish(job)).output).toBe(output);
    expect(existsSync(join(kbRoot, output))).toBe(true);
    const again = await prepare(directory);
    await writeMiddle(again, '# A / readable\\ title: with *unsafe? "characters" <and> | spaces\t here\n\nUpdated.');
    await finish(again);
    expect(await readFile(join(kbRoot, output), "utf8")).toContain("Updated.");
  });

  it("UTF-8 filename cap", async () => {
    await setup();
    const job = await prepare("sources/");
    await writeMiddle(job, `# ${"📚".repeat(100)}\n\nBody.`);
    expect((await finish(job)).output).toBe(`sources/${"📚".repeat(50)}.md`);
  });

  it.each(["sources/", OUTPUT])("output collision: %s", async (output) => {
    await setup();
    await mkdir(join(kbRoot, "sources", "example.com"), { recursive: true });
    const existing = '---\nraw: "raw/other/archive/"\n---\n# Existing source';
    const resolvedOutput = output.endsWith("/") ? "sources/My Post.md" : output;
    await writeFile(join(kbRoot, resolvedOutput), existing);
    const job = await prepare(output);
    await writeMiddle(job);
    await expect(finish(job)).rejects.toThrow(/different or unknown archive/);
    expect(await readFile(join(kbRoot, resolvedOutput), "utf8")).toBe(existing);
    expect(existsSync(join(kbRoot, job.workDir))).toBe(true);
  });

  it("parallel title collision", async () => {
    await setup();
    const other = "raw/example.com/other-post";
    await mkdir(join(kbRoot, other), { recursive: true });
    await writeFile(join(kbRoot, other, "meta.json"), await readFile(join(kbRoot, ARCHIVE, "meta.json")));
    await writeFile(join(kbRoot, other, "index.html"), HTML);
    const first = await prepare("sources/");
    const second = await prepareExtract({ archive: other, output: "sources/", baseDir: kbRoot });
    await writeMiddle(first);
    await writeMiddle(second);
    const results = await Promise.allSettled([finish(first), finish(second)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const failed = results.find((result) => result.status === "rejected");
    expect(failed?.reason.message).toMatch(/different or unknown archive/);
  });

  it.each([' /\\:*?"<>|', "index", "log", ".NET internals"])("unusable title filename: %s", async (title) => {
    await setup();
    const job = await prepare("sources/");
    await writeMiddle(job, `# ${title}\n\nBody.`);
    await expect(finish(job)).rejects.toThrow(/filename/);
    expect(existsSync(join(kbRoot, job.workDir))).toBe(true);
  });

  it("same archive with dot segment", async () => {
    await setup();
    const first = await prepare();
    await writeMiddle(first);
    await finish(first);
    const second = await prepareExtract({ archive: "raw/example.com/./blog-my-post", output: OUTPUT, baseDir: kbRoot });
    await writeMiddle(second, "# My Post\n\nUpdated.");
    await finish(second);
    expect(await readFile(join(kbRoot, OUTPUT), "utf8")).toContain("Updated.");
  });

  it("inferred fields", async () => {
    await setup();
    const job = await prepare();
    await writeMiddle(job, undefined, { ...FIELDS, author: "Grace Hopper", publication: "Naval Review" });
    await finish(job);
    const document = await readFile(join(kbRoot, OUTPUT), "utf8");
    expect(document).toContain('author: "Grace Hopper"');
    expect(document).toContain('publication: "Naval Review"');
    const again = await prepare();
    await writeMiddle(again, undefined, { ...FIELDS, author: "https://author.test", publication: "  " });
    await finish(again);
    const without = await readFile(join(kbRoot, OUTPUT), "utf8");
    expect(without).not.toMatch(/^(author|publication):/m);
  });

  it.each([
    ["no H1", "Just a paragraph.", FIELDS, /H1/],
    ["blank H1", "# \nParagraph.", FIELDS, /H1/],
    ["empty description", "# My Post", { ...FIELDS, description: "  " }, /description/],
    ["adoption miss", "# My Post\n\n![missing](images/missing.png)", FIELDS, /asset adoption failed/],
    ["remote image", "# My Post\n\n![remote](https://example.com/x.png)", FIELDS, /Invalid image refs/],
  ])("retains failed job: %s", async (_name, body, fields, error) => {
    await setup();
    const job = await prepare();
    await writeMiddle(job, body, fields);
    await expect(finish(job)).rejects.toThrow(error);
    expect(existsSync(join(kbRoot, job.workDir, "job.json"))).toBe(true);
    expect(existsSync(join(kbRoot, job.body))).toBe(true);
    expect(existsSync(join(kbRoot, OUTPUT))).toBe(false);
  });

  it.each([
    ["../raw/post", OUTPUT], ["/raw/post", OUTPUT], ["wiki/post", OUTPUT],
    [ARCHIVE, "sources/../outside.md"], [ARCHIVE, "/sources/post.md"],
    [ARCHIVE, "wiki/post.md"], [ARCHIVE, "sources/post.txt"],
  ])("invalid paths: %s %s", async (archive, output) => {
    await setup();
    await expect(prepareExtract({ archive, output, baseDir: kbRoot })).rejects.toThrow(/path/i);
    expect(existsSync(join(kbRoot, ".glin"))).toBe(false);
  });

  it("fresh prepare resets job", async () => {
    await setup();
    const job = await prepare();
    await writeMiddle(job);
    const second = await prepare("sources/Retitled.md");
    expect(second.workDir).toBe(job.workDir);
    expect(existsSync(join(kbRoot, job.body))).toBe(false);
    expect(existsSync(join(kbRoot, job.fields))).toBe(false);
    expect(JSON.parse(await readFile(join(kbRoot, job.workDir, "job.json"), "utf8"))).toEqual({
      archive: ARCHIVE, output: "sources/Retitled.md",
    });
  });
});

const PI_STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  const stdin = Buffer.concat(chunks).toString("utf8");
  const argv = process.argv.slice(2);
  fs.appendFileSync(process.env.PI_STUB_LOG, JSON.stringify({ argv, stdin }) + "\\n");
  if (process.env.PI_STUB_FAIL === "1") {
    process.stderr.write("stub failed\\n");
    process.exit(1);
  }
  const system = argv[argv.indexOf("--system-prompt") + 1] || "";
  if (system.startsWith("You write navigation metadata")) {
    const fields = { description: "A short navigation description.", author: null, publication: null };
    const fence = String.fromCharCode(96, 96, 96);
    process.stdout.write(fence + "json\\n" + JSON.stringify(fields) + "\\n" + fence + "\\n");
    return;
  }
  process.stdout.write("# My Post\\n\\nParagraph.\\n");
});
`;

const PI_FLAGS = [
  "--print", "--no-tools", "--no-session", "--no-context-files", "--no-skills", "--no-extensions",
];

async function withPi(stub: string | null, fn: () => Promise<void>): Promise<void> {
  const saved = {
    PATH: process.env.PATH,
    PI_STUB_LOG: process.env.PI_STUB_LOG,
    PI_STUB_FAIL: process.env.PI_STUB_FAIL,
  };
  const bin = await mkdtemp(join(tmpdir(), "glin-pi-"));
  try {
    if (stub) {
      await writeFile(join(bin, "pi"), stub);
      await chmod(join(bin, "pi"), 0o755);
      process.env.PI_STUB_LOG = join(bin, "calls.log");
    }
    process.env.PATH = stub ? `${bin}:${saved.PATH}` : bin;
    await fn();
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.PI_STUB_LOG === undefined) delete process.env.PI_STUB_LOG;
    else process.env.PI_STUB_LOG = saved.PI_STUB_LOG;
    if (saved.PI_STUB_FAIL === undefined) delete process.env.PI_STUB_FAIL;
    else process.env.PI_STUB_FAIL = saved.PI_STUB_FAIL;
    await rm(bin, { recursive: true, force: true });
  }
}

async function runExtractCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const program = new Command();
  program.exitOverride();
  program.option("-b, --base-dir <dir>", "kb");
  registerExtractCommand(program);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((message) => { stdout.push(String(message)); });
  const err = vi.spyOn(console, "error").mockImplementation((message) => { stderr.push(String(message)); });
  const previous = process.exitCode;
  process.exitCode = 0;
  let code = 0;
  try {
    await program.parseAsync(["node", "glin", "-b", kbRoot, "extract", "run", ...args], { from: "node" });
    code = process.exitCode ?? 0;
  } finally {
    log.mockRestore();
    err.mockRestore();
    process.exitCode = previous;
  }
  return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
}

async function stubCalls(): Promise<{ argv: string[]; stdin: string }[]> {
  const text = await readFile(process.env.PI_STUB_LOG!, "utf8");
  return text.trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; stdin: string });
}

describe("pi driver", () => {
  it("html flags and source", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, OUTPUT]);
      expect(result).toMatchObject({ code: 0, stderr: "" });
      expect(JSON.parse(result.stdout)).toMatchObject({ output: OUTPUT, adopted: [], deduplicated: [] });
      const htmlPrompt = await readFile(join(SKILL_ROOT, "prompts", "extract-html.md"), "utf8");
      const summaryPrompt = await readFile(join(SKILL_ROOT, "prompts", "summary.md"), "utf8");
      const calls = await stubCalls();
      expect(calls.map((call) => call.argv)).toEqual([
        [...PI_FLAGS, "--system-prompt", htmlPrompt, "--append-system-prompt", "", "--model", "openai/gpt-5.6-luna"],
        [...PI_FLAGS, "--system-prompt", summaryPrompt, "--append-system-prompt", "", "--model", "openai/gpt-5.6-luna"],
      ]);
      expect(calls[0].stdin).toBe([
        `<file name="${ARCHIVE}/index.html">`,
        HTML,
        "</file>",
        "",
        "Extract the main content of this HTML page into faithful markdown.",
        "Return only the markdown body (no frontmatter). Start with an H1 title.",
      ].join("\n"));
      expect(calls[1].stdin).toBe([
        "Extract navigation metadata for the following article:",
        "",
        "# My Post\n\nParagraph.",
      ].join("\n"));
      const document = await readFile(join(kbRoot, OUTPUT), "utf8");
      expect(document).toContain('title: "My Post"');
      expect(document).toContain('description: "A short navigation description."');
      expect(await readdir(join(kbRoot, ".glin", "work"))).toEqual([]);
    });
  });

  it("pdf prompt", async () => {
    await setup({ pdf: true });
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, OUTPUT]);
      expect(result.code).toBe(0);
      const pdfPrompt = await readFile(join(SKILL_ROOT, "prompts", "extract-pdf.md"), "utf8");
      const calls = await stubCalls();
      expect(calls[0].argv).toContain(pdfPrompt);
      expect(calls[0].stdin.startsWith(`<file name="${ARCHIVE}/document.pdf.txt">\nHello\n</file>`)).toBe(true);
      expect(calls[0].stdin).toContain("Extract the main content of this PDF into faithful markdown.");
      expect(await readFile(join(kbRoot, OUTPUT), "utf8")).toContain("type: Paper");
    });
  });

  it("directory output and model", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, "sources/example.com/", "--model", "custom/model"]);
      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout).output).toBe("sources/example.com/My Post.md");
      const calls = await stubCalls();
      expect(calls.every((call) => call.argv.at(-1) === "custom/model")).toBe(true);
    });
  });

  it("missing pi", async () => {
    await setup();
    await withPi(null, async () => {
      const result = await runExtractCli([ARCHIVE, OUTPUT]);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      expect(existsSync(join(kbRoot, OUTPUT))).toBe(false);
      const [workId] = await readdir(join(kbRoot, ".glin", "work"));
      expect(result.stderr).toBe(
        `glin extract run: pi is not installed or not on PATH. Work directory kept at .glin/work/${workId}.`,
      );
    });
  });

  it("stale stamp warns once", async () => {
    await setup();
    await writeFile(join(kbRoot, "AGENTS.md"), `${BEGIN_GLIN}\n<!-- glin-version: 0.0.0 -->\n${END_GLIN}\n`);
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, OUTPUT]);
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("glin: this KB was stamped by glin 0.0.0; run glin upgrade");
    });
  });

  it("pi failure", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      process.env.PI_STUB_FAIL = "1";
      const result = await runExtractCli([ARCHIVE, OUTPUT]);
      expect(result.code).toBe(1);
      const [workId] = await readdir(join(kbRoot, ".glin", "work"));
      expect(result.stderr).toBe(
        `glin extract run: pi exited 1: stub failed. Work directory kept at .glin/work/${workId}.`,
      );
    });
  });
});

/** Tiny one-page PDF whose text layer is "Hello". */
const MINIMAL_PDF = new TextEncoder().encode(`%PDF-1.4
1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj
2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj
3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj
4 0 obj<< /Length 44 >>stream
BT /F1 24 Tf 100 100 Td (Hello) Tj ET
endstream
endobj
5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000266 00000 n 
0000000361 00000 n 
trailer<< /Size 6 /Root 1 0 R >>
startxref
441
%%EOF`);
