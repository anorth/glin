import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BEGIN_GLIN, END_GLIN, checkStamp, requireBaseDir, resolveBaseDir } from "./kb.js";
import { renderStamp } from "./stamp-render.js";
import { GLIN_VERSION } from "./version.js";

describe("resolveBaseDir", () => {
  it("returns cwd when baseDir is omitted", () => {
    expect(resolveBaseDir()).toBe(process.cwd());
  });

  it("resolves relative baseDir against cwd", async () => {
    const dir = await mkdtemp(join(tmpdir(), "glin-kb-test-"));
    expect(resolveBaseDir(dir)).toBe(dir);
  });
});

describe("requireBaseDir", () => {
  it("throws when raw/ is missing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "glin-kb-test-"));
    expect(() => requireBaseDir(dir)).toThrow(/raw\/ directory not found/);
    expect(() => requireBaseDir(dir)).toThrow(/--base-dir/);
  });

  it("returns the base dir when raw/ exists", async () => {
    const dir = await mkdtemp(join(tmpdir(), "glin-kb-test-"));
    await mkdir(join(dir, "raw"), { recursive: true });
    expect(requireBaseDir(dir)).toBe(dir);
  });
});

describe("checkStamp", () => {
  it("stale version or hash", async () => {
    const root = await mkdtemp(join(tmpdir(), "glin-kb-stamp-"));
    try {
      expect(checkStamp(root)).toBeUndefined();
      await writeFile(join(root, "AGENTS.md"), "Human only\n");
      expect(checkStamp(root)).toBeUndefined();

      const hash = renderStamp().hash;
      const cases: Array<{ marker: string; message: string | undefined }> = [
        {
          marker: "<!-- glin-version: 0.0.0 -->",
          message: "glin: this KB was stamped by glin 0.0.0; run glin upgrade",
        },
        {
          marker: "",
          message: "glin: this KB was stamped by glin unversioned; run glin upgrade",
        },
        {
          marker: `<!-- glin-version: ${GLIN_VERSION} -->`,
          message: "glin: this KB's stamped files differ from this glin; run glin upgrade",
        },
        {
          marker: `<!-- glin-version: ${GLIN_VERSION} 000000000000 -->`,
          message: "glin: this KB's stamped files differ from this glin; run glin upgrade",
        },
        {
          marker: `<!-- glin-version: ${GLIN_VERSION} ${hash} -->`,
          message: undefined,
        },
        {
          marker: `<!-- glin-version: 99.0.0 ${hash} -->`,
          message: undefined,
        },
      ];
      for (const { marker, message } of cases) {
        await writeFile(join(root, "AGENTS.md"), `${BEGIN_GLIN}\n${marker}\n${END_GLIN}\n`);
        expect(checkStamp(root)).toBe(message);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
