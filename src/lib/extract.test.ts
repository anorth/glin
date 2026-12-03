import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { finishExtract, prepareExtract, type ExtractPrepared } from "./extract.js";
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

function prepare(output = "sources/example.com") {
  return prepareExtract({ archive: ARCHIVE, output, baseDir: kbRoot });
}
function finish(job: ExtractPrepared) {
  return finishExtract({ workDir: job.workDir, baseDir: kbRoot });
}

describe("extraction protocol", () => {
  it("reduced staging preserves raw", async () => {
    await setup();
    const raw = Buffer.from('<html><head><style>body {color: red}</style></head><body><p class="text">Body</p><!-- comment --><img src="images/chart.png" width="500"></body></html>');
    const rawPath = join(kbRoot, ARCHIVE, "index.html");
    await writeFile(rawPath, raw);
    const job = await prepare();
    expect(await readFile(join(kbRoot, job.input), "utf8")).toBe(
      '<html>\n<head></head>\n<body>\n<p>Body</p><img src="images/chart.png"></body></html>',
    );
    expect(await readFile(rawPath)).toEqual(raw);
  });

  it("HTML parity and assets", async () => {
    await setup({ author: "Ada Lovelace", publication: "Example Journal" });
    const job = await prepare();
    expect(job.kind).toBe("html");
    expect(await readFile(join(kbRoot, job.input), "utf8")).toBe("<html>\n<body>\n<h1>Hi</h1>\n<p>Body</p></body></html>");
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
    expect(await readFile(join(kbRoot, "sources/example.com/Hello Paper.md"), "utf8")).toBe([
      "---", "type: Paper", 'title: "Hello Paper"', 'resource: "https://example.com/canonical"',
      'fetched: "2026-07-14"', `raw: "${ARCHIVE}/"`, 'description: "A short navigation description."', "---", "",
      "# Hello Paper", "", "Hello from the PDF.",
    ].join("\n"));
  });

  it.each(["sources", "sources/", "sources/example.com", "sources/example.com/"])("title filename: %s", async (directory) => {
    await setup();
    const job = await prepare(directory);
    await writeMiddle(job, '# A / readable\\ title: with *unsafe? "characters" <and> | spaces\t here\n\nBody.');
    const output = `${directory.replace(/\/$/, "")}/A readable title with unsafe characters and spaces here.md`;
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

  it.each(['---\nraw: "raw/other/archive/"\n---\n# Existing', "# Hand-made"])("occupied title: %s", async (existing) => {
    await setup();
    await mkdir(join(kbRoot, "sources"), { recursive: true });
    await writeFile(join(kbRoot, "sources/My Post.md"), existing);
    await writeFile(join(kbRoot, "sources/My Post 2.md"), existing);
    const job = await prepare("sources");
    await writeMiddle(job);
    expect((await finish(job)).output).toBe("sources/My Post 3.md");
    expect(await readFile(join(kbRoot, "sources/My Post.md"), "utf8")).toBe(existing);
    expect(await readFile(join(kbRoot, "sources/My Post 2.md"), "utf8")).toBe(existing);
  });

  it("same title across archives", async () => {
    await setup();
    const other = "raw/example.com/other-post";
    await mkdir(join(kbRoot, other), { recursive: true });
    await writeFile(join(kbRoot, other, "meta.json"), await readFile(join(kbRoot, ARCHIVE, "meta.json")));
    await writeFile(join(kbRoot, other, "index.html"), HTML);
    const first = await prepare("sources");
    await writeMiddle(first);
    expect((await finish(first)).output).toBe("sources/My Post.md");
    const second = await prepareExtract({ archive: other, output: "sources", baseDir: kbRoot });
    await writeMiddle(second);
    expect((await finish(second)).output).toBe("sources/My Post 2.md");
    const otherSource = await readFile(join(kbRoot, "sources/My Post 2.md"), "utf8");
    expect(otherSource).toContain(`raw: "${other}/"`);
    const again = await prepare("sources");
    await writeMiddle(again, "# My Post\n\nUpdated.");
    expect((await finish(again)).output).toBe("sources/My Post.md");
    expect(await readFile(join(kbRoot, "sources/My Post.md"), "utf8")).toContain("Updated.");
    expect(await readFile(join(kbRoot, "sources/My Post 2.md"), "utf8")).toBe(otherSource);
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
    const results = await Promise.all([finish(first), finish(second)]);
    expect(results.map((result) => result.output).sort()).toEqual(["sources/My Post 2.md", "sources/My Post.md"]);
    const documents = await Promise.all(results.map((result) => readFile(join(kbRoot, result.output), "utf8")));
    expect(documents.filter((document) => document.includes(`raw: "${ARCHIVE}/"`))).toHaveLength(1);
    expect(documents.filter((document) => document.includes(`raw: "${other}/"`))).toHaveLength(1);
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
    const second = await prepareExtract({ archive: "raw/example.com/./blog-my-post", output: "sources/example.com", baseDir: kbRoot });
    expect(second.workDir).toBe(first.workDir);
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
    [ARCHIVE, "wiki/post"], [ARCHIVE, OUTPUT],
  ])("invalid paths: %s %s", async (archive, output) => {
    await setup();
    await expect(prepareExtract({ archive, output, baseDir: kbRoot })).rejects.toThrow(/path/i);
    expect(existsSync(join(kbRoot, ".glin"))).toBe(false);
  });

  it("fresh prepare resets job", async () => {
    await setup();
    const job = await prepare();
    await writeMiddle(job);
    const second = await prepare("sources/elsewhere");
    expect(second.workDir).toBe(job.workDir);
    expect(existsSync(join(kbRoot, job.body))).toBe(false);
    expect(existsSync(join(kbRoot, job.fields))).toBe(false);
    expect(JSON.parse(await readFile(join(kbRoot, job.workDir, "job.json"), "utf8"))).toEqual({
      archive: ARCHIVE, output: "sources/elsewhere/",
    });
  });

  it("replaces the same archive when the H1 changes", async () => {
    await setup();
    const first = await prepare("sources/example.com/");
    await writeMiddle(first, "# Original Title\n\nBody.");
    expect((await finish(first)).output).toBe("sources/example.com/Original Title.md");
    const second = await prepare("sources/example.com/");
    await writeMiddle(second, "# Retitled Post\n\nUpdated.");
    expect((await finish(second)).output).toBe("sources/example.com/Original Title.md");
    expect(existsSync(join(kbRoot, "sources/example.com/Retitled Post.md"))).toBe(false);
    const document = await readFile(join(kbRoot, "sources/example.com/Original Title.md"), "utf8");
    expect(document).toContain("# Retitled Post");
    expect(document).toContain("Updated.");
  });

  it("refuses several sources for one archive in a directory", async () => {
    await setup();
    await mkdir(join(kbRoot, "sources"), { recursive: true });
    const front = `---\nraw: "${ARCHIVE}/"\n---\n# Old`;
    await writeFile(join(kbRoot, "sources/One.md"), front);
    await writeFile(join(kbRoot, "sources/Two.md"), front);
    const job = await prepare("sources/");
    await writeMiddle(job, "# New Title\n\nBody.");
    await expect(finish(job)).rejects.toThrow(/several sources/);
    expect(existsSync(join(kbRoot, "sources/New Title.md"))).toBe(false);
  });

  it("replaces unsafe filename characters with spaces", async () => {
    await setup();
    const job = await prepare("sources/");
    await writeMiddle(job, "# foo/bar:baz\n\nBody.");
    expect((await finish(job)).output).toBe("sources/foo bar baz.md");
    const dotted = await prepare("sources/example.com/");
    await writeMiddle(dotted, "# Hello...\n\nBody.");
    expect((await finish(dotted)).output).toBe("sources/example.com/Hello.md");
  });

  it.each(["sources/index.md", "sources/log.md", "sources/example.com/.secret.md"])(
    "rejects .md output %s",
    async (output) => {
      await setup();
      await expect(prepare(output)).rejects.toThrow(/directory under sources\/, not a \.md file/);
      expect(existsSync(join(kbRoot, ".glin"))).toBe(false);
    },
  );

  it("names a missing body.md", async () => {
    await setup();
    const job = await prepare();
    await expect(finish(job)).rejects.toThrow(`body.md not found in ${job.workDir}; write it before finish`);
    await writeFile(join(kbRoot, job.body), "# My Post\n\nBody.");
    await writeFile(join(kbRoot, job.fields), "{");
    await expect(finish(job)).rejects.toThrow(`fields.json in ${job.workDir} is not valid JSON.`);
  });

  it("prepare rejects broken meta before staging", async () => {
    await setup();
    await writeFile(join(kbRoot, ARCHIVE, "meta.json"), JSON.stringify({ sourceUrl: "https://example.com/post" }));
    await expect(prepare()).rejects.toThrow(/meta\.json missing usable fetched timestamp/);
    expect(existsSync(join(kbRoot, ".glin"))).toBe(false);
  });

  it("finish revalidates meta before adopting assets", async () => {
    await setup();
    const job = await prepare();
    await writeMiddle(job, "# My Post\n\n![chart](images/chart.png)");
    await writeFile(join(kbRoot, ARCHIVE, "meta.json"), JSON.stringify({ sourceUrl: "https://example.com/post" }));
    await expect(finish(job)).rejects.toThrow(/fetched/);
    expect(existsSync(join(kbRoot, "assets", `${PNG_HASH}.png`))).toBe(false);
  });

  it("prompts are content rules", async () => {
    for (const name of ["extract-html.md", "extract-pdf.md", "summary.md"]) {
      const text = (await readFile(join(SKILL_ROOT, "prompts", name), "utf8")).toLowerCase();
      expect(text).not.toContain("you have no tools");
      expect(text).not.toContain("<file> block");
      expect(text).not.toMatch(/reply with|return only/);
    }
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
