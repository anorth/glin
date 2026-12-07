import { existsSync } from "node:fs";
import { chmod, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BEGIN_GLIN, END_GLIN, checkStamp } from "../lib/kb.js";
import { SKILL_ROOT } from "../lib/paths.js";
import { registerExtractCommand } from "./extract.js";

const ARCHIVE = "raw/example.com/blog-my-post";
const DIRECTORY = "sources/example.com";
const OUTPUT = "sources/example.com/My Post.md";
const HTML = "<html><body><h1>My Post</h1><p>Paragraph.</p></body></html>";
const BLOCKS = "[BLOCK 1]\n# My Post\n\n[BLOCK 2]\nParagraph.";
let kbRoot: string;

afterEach(async () => {
  if (kbRoot) await rm(kbRoot, { recursive: true, force: true });
});

async function setup(options: { pdf?: boolean } = {}): Promise<void> {
  kbRoot = await mkdtemp(join(tmpdir(), "glin-extract-cli-"));
  const archivePath = join(kbRoot, ARCHIVE);
  await mkdir(archivePath, { recursive: true });
  await writeFile(join(archivePath, "meta.json"), JSON.stringify({
    sourceUrl: "https://example.com/blog/my-post",
    finalUrl: "https://example.com/blog/my-post/",
    canonicalUrl: "https://example.com/canonical",
    fetched: "2026-07-14T12:00:00.000Z",
    title: "Meta Title | Example",
  }));
  await writeFile(join(archivePath, options.pdf ? "document.pdf" : "index.html"), options.pdf ? MINIMAL_PDF : HTML);
}

const PI_STUB = `#!/usr/bin/env node
const fs = require("node:fs");
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  const stdin = Buffer.concat(chunks).toString("utf8");
  const argv = process.argv.slice(2);
  fs.appendFileSync(process.env.PI_STUB_LOG, JSON.stringify({ argv, stdin }) + "\\n");
  if (process.env.PI_STUB_REPLIES) {
    const replies = JSON.parse(process.env.PI_STUB_REPLIES);
    const count = fs.readFileSync(process.env.PI_STUB_LOG, "utf8").trim().split("\\n").length;
    process.stdout.write(replies[count - 1]);
    return;
  }
  if (process.env.PI_STUB_FAIL === "1") {
    process.stderr.write("stub failed\\n");
    process.exit(1);
  }
  const system = argv.includes("--system-prompt") ? argv[argv.indexOf("--system-prompt") + 1] : stdin;
  if (process.env.PI_STUB_BODY && !system.startsWith("You write navigation metadata")) {
    process.stdout.write(process.env.PI_STUB_BODY);
    return;
  }
  if (system.startsWith("You select article content")) {
    process.stdout.write(JSON.stringify({keep: [[1, 2]], title: "My Post", description: "A short navigation description."}));
    return;
  }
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

const BODY_CUE = "Return only the markdown body (no frontmatter, no preamble, no fences). Start with an H1 title.";

async function withPi(stub: string | null, fn: () => Promise<void>): Promise<void> {
  const saved = {
    PATH: process.env.PATH,
    PI_STUB_LOG: process.env.PI_STUB_LOG,
    PI_STUB_FAIL: process.env.PI_STUB_FAIL,
    PI_STUB_BODY: process.env.PI_STUB_BODY,
    PI_STUB_REPLIES: process.env.PI_STUB_REPLIES,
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
    if (saved.PI_STUB_BODY === undefined) delete process.env.PI_STUB_BODY;
    else process.env.PI_STUB_BODY = saved.PI_STUB_BODY;
    if (saved.PI_STUB_REPLIES === undefined) delete process.env.PI_STUB_REPLIES;
    else process.env.PI_STUB_REPLIES = saved.PI_STUB_REPLIES;
    await rm(bin, { recursive: true, force: true });
  }
}

async function runExtractCli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return extractCli("run", args);
}

async function extractCli(subcommand: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const program = new Command();
  program.exitOverride();
  program.option("-b, --base-dir <dir>", "kb");
  program.hook("preAction", () => {
    const message = checkStamp(kbRoot);
    if (message) console.error(message);
  });
  registerExtractCommand(program);
  const stdout: string[] = [];
  const stderr: string[] = [];
  const log = vi.spyOn(console, "log").mockImplementation((message) => { stdout.push(String(message)); });
  const err = vi.spyOn(console, "error").mockImplementation((message) => { stderr.push(String(message)); });
  const previous = process.exitCode;
  process.exitCode = 0;
  let code = 0;
  try {
    await program.parseAsync(["node", "glin", "-b", kbRoot, "extract", subcommand, ...args], { from: "node" });
    code = process.exitCode ?? 0;
  } finally {
    log.mockRestore();
    err.mockRestore();
    process.exitCode = previous;
  }
  return { code, stdout: stdout.join("\n"), stderr: stderr.join("\n") };
}

const START = "First article paragraph with enough words to establish the beginning.";
const MIDDLE = "The missing middle paragraph contains important details about the subject.";
const END = "Last article paragraph with enough words to establish the ending.";

describe("missing blocks CLI", () => {
  it("finish reports gaps and writes", async () => {
    await setup();
    await writeFile(join(kbRoot, ARCHIVE, "index.html"), `<p>${START}</p><p>${MIDDLE}</p><p>${END}</p>`);
    const prepared = await extractCli("prepare", [ARCHIVE, DIRECTORY]);
    const job = JSON.parse(prepared.stdout);
    await writeFile(join(kbRoot, job.selection), JSON.stringify({ keep: [[1, 1], [3, 3]], title: "My Post", description: "A useful article." }));
    const result = await extractCli("finish", [job.workDir]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toMatchObject({ output: OUTPUT, gaps: [{ block: 2, text: MIDDLE }] });
    expect(JSON.parse(result.stdout)).not.toHaveProperty('missing');
    expect(existsSync(join(kbRoot, job.workDir))).toBe(false);
  });

  it("check multiple sources exits zero with flags", async () => {
    await setup();
    await writeFile(join(kbRoot, ARCHIVE, "index.html"), `<p>${START}</p><p>${MIDDLE}</p><p>${END}</p>`);
    await mkdir(join(kbRoot, DIRECTORY), { recursive: true });
    await writeFile(join(kbRoot, OUTPUT), `---\nraw: ${ARCHIVE}/\n---\n# My Post\n\n${START}\n\n${END}`);
    const other = `${DIRECTORY}/Other.md`;
    await writeFile(join(kbRoot, other), "# No raw field");
    const result = await extractCli("check", [OUTPUT, other]);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual([
      { source: OUTPUT, missing: [{ tag: "p", text: MIDDLE }] },
      { source: other, skipped: "No raw field" },
    ]);
    const error = await extractCli("check", ["sources/absent.md"]);
    expect(error.code).toBe(1);
    expect(error.stdout).toBe("");
    expect(error.stderr).toContain("glin extract check:");
  });

  it.each([
    ["restored gap", [[1, 1], [3, 3]], JSON.stringify({ keep: [[1, 3]], title: "My Post", description: "A useful article." }), true, 2],
    ["invalid second look", [[1, 1], [3, 3]], "{", false, 2],
    ["no gap", [[1, 3]], "{", true, 1],
  ])("%s", async (_name, keep, secondReply, restored, count) => {
    await setup();
    await writeFile(join(kbRoot, ARCHIVE, "index.html"), `<p>${START}</p><p>${MIDDLE}</p><p>${END}</p>`);
    await withPi(PI_STUB, async () => {
      const first = JSON.stringify({ keep, title: "My Post", description: "A useful article." });
      process.env.PI_STUB_REPLIES = JSON.stringify([first, secondReply]);
      const result = await runExtractCli([ARCHIVE, DIRECTORY, "--cli", "pi"]);
      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout).gaps).toEqual(restored ? [] : [{ block: 2, text: MIDDLE }]);
      const calls = await stubCalls();
      expect(calls).toHaveLength(count);
      if (restored) expect(result.stderr).not.toContain("second look");
      else expect(result.stderr.trim()).toBe("glin extract run: second look rejected (selection: invalid JSON); kept the first selection");
      if (count === 2) {
        expect(calls[1].stdin).toContain(first);
        expect(calls[1].stdin).toContain(`[BLOCK 2] ${MIDDLE}`);
        expect(calls[1].stdin).toContain("These blocks inside the article were skipped. Article text often continues after embedded cards, images and promotions. Check each one and its section, and return the final selection JSON, dropping only chrome or promotion.");
      }
      const source = await readFile(join(kbRoot, OUTPUT), "utf8");
      expect(source.includes(MIDDLE)).toBe(restored);
    });
  });
});

async function stubCalls(): Promise<{ argv: string[]; stdin: string }[]> {
  const text = await readFile(process.env.PI_STUB_LOG!, "utf8");
  return text.trim().split("\n").map((line) => JSON.parse(line) as { argv: string[]; stdin: string });
}

describe("pi driver", () => {
  it("rejects .md output", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, OUTPUT]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("directory under sources/, not a .md file");
      expect(existsSync(process.env.PI_STUB_LOG!)).toBe(false);
      expect(existsSync(join(kbRoot, ".glin"))).toBe(false);
    });
  });

  it("html flags and source", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result).toMatchObject({ code: 0, stderr: "" });
      expect(JSON.parse(result.stdout)).toMatchObject({ output: OUTPUT, adopted: [], deduplicated: [] });
      const htmlPrompt = await readFile(join(SKILL_ROOT, "prompts", "select-html.md"), "utf8");
      const calls = await stubCalls();
      expect(calls.map((call) => call.argv)).toEqual([
        [...PI_FLAGS, "--system-prompt", htmlPrompt, "--append-system-prompt", ""],
      ]);
      expect(calls[0].stdin).toMatch(/<file name=".glin\/work\/[^/]+\/blocks.md">/);
      expect(calls[0].stdin).toContain(BLOCKS);
      expect(calls[0].stdin).toContain("Return only the selection JSON object");
      const document = await readFile(join(kbRoot, OUTPUT), "utf8");
      expect(document).toContain('title: "My Post"');
      expect(document).toContain('description: "A short navigation description."');
      expect(await readdir(join(kbRoot, ".glin", "work"))).toEqual([]);
    });
  });

  it("pdf prompt", async () => {
    await setup({ pdf: true });
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(0);
      const pdfPrompt = await readFile(join(SKILL_ROOT, "prompts", "extract-pdf.md"), "utf8");
      const calls = await stubCalls();
      expect(calls).toHaveLength(2);
      expect(calls[0].argv).toContain(pdfPrompt);
      expect(calls[0].stdin.startsWith(`<file name="${ARCHIVE}/document.pdf.txt">\nHello\n</file>`)).toBe(true);
      expect(calls[0].stdin).toContain(BODY_CUE);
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
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      expect(existsSync(join(kbRoot, OUTPUT))).toBe(false);
      const [workId] = await readdir(join(kbRoot, ".glin", "work"));
      expect(result.stderr).toBe(
        `glin extract run: pi is not installed or not on PATH.\nWork directory kept at .glin/work/${workId}.`,
      );
    });
  });

  it("stale stamp warns once", async () => {
    await setup();
    await writeFile(join(kbRoot, "AGENTS.md"), `${BEGIN_GLIN}\n<!-- glin-version: 0.0.0 -->\n${END_GLIN}\n`);
    await withPi(PI_STUB, async () => {
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("glin: this KB was stamped by glin 0.0.0; run glin upgrade");
    });
  });

  it("invalid selection retries once with identical input", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      process.env.PI_STUB_BODY = '{"keep":[[1,99]],"title":"My Post","description":"Article"}';
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('selection: range [1, 99] is out of bounds (1-2)');
      const calls = await stubCalls();
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual(calls[1]);
      expect(result.stderr).toContain('Work directory kept');
    });
  });

  it("bad JSON retries and recovers", async () => {
    await setup();
    const stub = PI_STUB.replace('process.stdout.write(process.env.PI_STUB_BODY);',
      'process.stdout.write(fs.readFileSync(process.env.PI_STUB_LOG, "utf8").trim().split("\\n").length === 1 ? "{" : process.env.PI_STUB_BODY);');
    await withPi(stub, async () => {
      process.env.PI_STUB_BODY = JSON.stringify({ keep: [[1, 2]], title: "My Post", description: 'Recovered' });
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(0);
      expect(await stubCalls()).toHaveLength(2);
    });
  });

  it("pi failure", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      process.env.PI_STUB_FAIL = "1";
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(1);
      const [workId] = await readdir(join(kbRoot, ".glin", "work"));
      expect(result.stderr).toBe(
        `glin extract run: pi exited 1: stub failed\nWork directory kept at .glin/work/${workId}.`,
      );
    });
  });

  it("no H1 before summary", async () => {
    await setup({ pdf: true });
    const reply = `not markdown ${"x".repeat(250)}`;
    await withPi(PI_STUB, async () => {
      process.env.PI_STUB_BODY = reply;
      const result = await runExtractCli([ARCHIVE, DIRECTORY]);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe("");
      const calls = await stubCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0].stdin).toContain(BODY_CUE);
      expect(result.stderr).toContain("pi extraction has no leading H1.");
      expect(result.stderr).toContain(reply.slice(0, 200));
      expect(result.stderr).not.toContain(reply.slice(0, 201));
      const [workId] = await readdir(join(kbRoot, ".glin", "work"));
      expect(result.stderr.endsWith(`\nWork directory kept at .glin/work/${workId}.`)).toBe(true);
      expect(existsSync(join(kbRoot, OUTPUT))).toBe(false);
      expect(existsSync(join(kbRoot, ".glin", "work", workId, "body.md"))).toBe(false);
    });
  });
});

describe("custom CLI driver", () => {
  it("stdin and shell command", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      // The stub is on PATH; quoting and arguments must survive shell dispatch.
      const result = await runExtractCli([ARCHIVE, DIRECTORY, "--cli", "pi 'argument with spaces'"]);
      expect(result).toMatchObject({ code: 0, stderr: "" });
      const calls = await stubCalls();
      expect(calls).toHaveLength(1);
      expect(calls[0].argv).toEqual(["argument with spaces"]);
      const htmlPrompt = await readFile(join(SKILL_ROOT, "prompts/select-html.md"), "utf8");
      expect(calls[0].stdin.startsWith(htmlPrompt.trimEnd() + "\n\n<file")).toBe(true);
      expect(calls[0].stdin).toContain(BLOCKS);
      expect(calls[0].stdin).toContain("Return only the selection JSON object");
      expect(await readFile(join(kbRoot, OUTPUT), "utf8")).toContain("# My Post\n\nParagraph.");
    });
  });

  it("no H1 before summary", async () => {
    await setup({ pdf: true });
    await withPi(PI_STUB, async () => {
      process.env.PI_STUB_BODY = "no title";
      const result = await runExtractCli([ARCHIVE, DIRECTORY, "--cli", "pi"]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("CLI extraction has no leading H1");
      expect(result.stderr).toContain("Work directory kept");
      expect(await stubCalls()).toHaveLength(1);
    });
  });

  it("CLI failure", async () => {
    await setup();
    await withPi(PI_STUB, async () => {
      process.env.PI_STUB_FAIL = "1";
      const result = await runExtractCli([ARCHIVE, DIRECTORY, "--cli", "pi"]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("CLI exited 1: stub failed");
      expect(result.stderr).toContain("Work directory kept");
    });
  });

  it.each([["--cli", "pi", "--model", "custom/model"], ["--cli", " "]])("invalid options %j", async (...args) => {
    await setup();
    const result = await runExtractCli([ARCHIVE, DIRECTORY, ...args]);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/--model applies only|--cli must not be empty/);
    expect(existsSync(join(kbRoot, ".glin"))).toBe(false);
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
