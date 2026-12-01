import { chmod, lstat, mkdtemp, mkdir, open, readFile, readdir, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BEGIN_GLIN, END_GLIN } from "./kb.js";
import { GLIN_COMMAND } from "./stamp-render.js";
import { initKnowledgeBase, upgradeKnowledgeBase } from "./stamp.js";
import { GLIN_VERSION } from "./version.js";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, mkdir: vi.fn(actual.mkdir), open: vi.fn(actual.open), rename: vi.fn(actual.rename) };
});

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "glin-stamp-"));
});
afterEach(async () => {
  vi.restoreAllMocks();
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  vi.mocked(mkdir).mockImplementation(actual.mkdir);
  vi.mocked(open).mockImplementation(actual.open);
  vi.mocked(rename).mockImplementation(actual.rename);
  await rm(root, { recursive: true, force: true });
});

describe("stamping", () => {
  it("guest skeleton", async () => {
    await initKnowledgeBase(root);
    expect((await readdir(root)).sort()).toEqual([
      ".gitignore", "AGENTS.md", "CLAUDE.md", "assets", "index.md", "raw", "sources", "wiki",
    ]);
    const agents = await readFile(join(root, "AGENTS.md"), "utf8");
    expect(agents).toMatch(new RegExp(`<!-- glin-version: ${GLIN_VERSION} [0-9a-f]{12} -->`));
    expect(agents).toContain(GLIN_COMMAND);
    expect(agents).not.toContain(root);
    expect(agents).not.toContain("equivalent");
    expect(agents).not.toContain("{{GLIN_");
    const other = await mkdtemp(join(tmpdir(), "glin-stamp-"));
    try {
      await initKnowledgeBase(other);
      const otherAgents = await readFile(join(other, "AGENTS.md"), "utf8");
      expect(otherAgents.match(/<!-- glin-version: .* -->/)?.[0]).toBe(
        agents.match(/<!-- glin-version: .* -->/)?.[0],
      );
      expect(otherAgents).not.toContain(other);
    } finally {
      await rm(other, { recursive: true, force: true });
    }
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
    expect(await readFile(join(root, ".gitignore"), "utf8")).toBe(".claude/skills/\n.agents/skills/\n.glin/work/\n");
    expect(await initKnowledgeBase(root)).toEqual({ path: root, created: [], stamped: [] });
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe(agents);
  });

  it("append to human files", async () => {
    await writeFile(join(root, "AGENTS.md"), "# Research\nHuman instructions.");
    await writeFile(join(root, "CLAUDE.md"), "Custom Claude instructions.");
    await writeFile(join(root, "index.md"), "Human navigation prose.\n");
    await writeFile(join(root, ".gitignore"), "private/\n/.agents/skills\n");
    await initKnowledgeBase(root);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toMatch(/^# Research\nHuman instructions\.\n\n<!-- BEGIN GLIN -->/);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("Custom Claude instructions.\n@AGENTS.md\n");
    expect(await readFile(join(root, "index.md"), "utf8")).toBe("Human navigation prose.\n");
    expect(await readFile(join(root, ".gitignore"), "utf8")).toBe("private/\n/.agents/skills\n.claude/skills/\n.glin/work/\n");

    const linked = await mkdtemp(join(tmpdir(), "glin-stamp-link-"));
    try {
      await writeFile(join(linked, "AGENTS.md"), "# Human\n");
      await symlink(join(linked, "AGENTS.md"), join(linked, "CLAUDE.md"));
      await initKnowledgeBase(linked);
      expect(await readFile(join(linked, "AGENTS.md"), "utf8")).not.toContain("@AGENTS.md");
    } finally {
      await rm(linked, { recursive: true, force: true });
    }
  });

  it.each(["new", "existing"])("interrupted write (%s)", async (state) => {
    const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    if (state === "existing") await writeFile(join(root, "AGENTS.md"), "Human instructions\n");
    vi.mocked(open).mockImplementationOnce(async (path, flags, mode) => {
      const file = await actual.open(path, flags, mode);
      vi.spyOn(file, "writeFile").mockImplementationOnce(async () => {
        await file.write("Partial content");
        throw new Error("ENOSPC: injected full disk");
      });
      return file;
    });
    await expect(initKnowledgeBase(root)).rejects.toThrow(/AGENTS\.md[^]*ENOSPC[^]*Nothing was changed\.\nFix access to .*AGENTS\.md, then rerun glin init/);
    expect(await readdir(root)).toEqual(state === "existing" ? ["AGENTS.md"] : []);
    if (state === "existing") expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe("Human instructions\n");
    await initKnowledgeBase(root);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toContain(BEGIN_GLIN);
  });

  it("failed rename", async () => {
    await writeFile(join(root, "AGENTS.md"), "Human instructions\n");
    vi.mocked(rename).mockRejectedValueOnce(new Error("EACCES: injected rename denial"));
    await expect(initKnowledgeBase(root)).rejects.toThrow(/AGENTS\.md[^]*Nothing was changed/);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe("Human instructions\n");
    expect(await readdir(root)).toEqual(["AGENTS.md"]);
  });

  it.each(["AGENTS.md", "CLAUDE.md", ".gitignore"])("preserve linked private file (%s)", async (name) => {
    await mkdir(join(root, "instructions"));
    const target = join(root, "instructions", name);
    await writeFile(target, "Human instructions\n");
    await chmod(target, 0o600);
    await symlink(target, join(root, name));
    await initKnowledgeBase(root);
    expect((await lstat(join(root, name))).isSymbolicLink()).toBe(true);
    expect(await readFile(target, "utf8")).toMatch(/^Human instructions\n/);
    expect(await readFile(target, "utf8")).not.toBe("Human instructions\n");
    expect((await stat(target)).mode & 0o777).toBe(0o600);
  });

  it("preserve private file mode", async () => {
    await writeFile(join(root, "AGENTS.md"), "Human instructions\n");
    await chmod(join(root, "AGENTS.md"), 0o600);
    await initKnowledgeBase(root);
    expect((await stat(join(root, "AGENTS.md"))).mode & 0o777).toBe(0o600);
  });

  it("rerun with human content", async () => {
    await writeFile(join(root, "AGENTS.md"), "Human header\n");
    await writeFile(join(root, "CLAUDE.md"), "Human Claude\n");
    await writeFile(join(root, "index.md"), "Human index\n");
    await initKnowledgeBase(root);
    const agents = await readFile(join(root, "AGENTS.md"), "utf8") + "Human footer\n";
    await writeFile(join(root, "AGENTS.md"), agents);
    const claude = await readFile(join(root, "CLAUDE.md"), "utf8");
    await initKnowledgeBase(root);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe(agents);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe(claude);
    expect(await readFile(join(root, "index.md"), "utf8")).toBe("Human index\n");
    await writeFile(join(root, "AGENTS.md"), agents.replace(/<!-- BEGIN GLIN -->[\s\S]*<!-- END GLIN -->/, `${BEGIN_GLIN}\nold\n${END_GLIN}`));
    await rm(join(root, "raw"), { recursive: true });
    await rm(join(root, "CLAUDE.md"));
    await rm(join(root, ".gitignore"));
    await initKnowledgeBase(root);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe(agents);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
    expect(await readFile(join(root, ".gitignore"), "utf8")).toContain(".glin/work/");
    expect(await readdir(root)).toContain("raw");
  });

  it("late init failure", async () => {
    await mkdir(join(root, "CLAUDE.md"));
    let message = "";
    try {
      await initKnowledgeBase(root);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(join(root, "CLAUDE.md"));
    for (const path of ["AGENTS.md"]) {
      expect(message).toContain(`  ${path}\n`);
    }
    expect(message).toContain("rerun glin init");
    await rm(join(root, "CLAUDE.md"), { recursive: true });
    await initKnowledgeBase(root);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
  });

  it("upgrade failure report", async () => {
    await initKnowledgeBase(root);
    await rm(join(root, "CLAUDE.md"));
    await mkdir(join(root, "CLAUDE.md"));
    const agents = await readFile(join(root, "AGENTS.md"), "utf8");
    await writeFile(join(root, "AGENTS.md"), agents.replace(/<!-- glin-version: .* -->/, "old stamp"));
    await expect(upgradeKnowledgeBase(root)).rejects.toThrow(/Already created or changed[^]* {2}AGENTS\.md\nFix access to .*then rerun glin upgrade\./);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe(agents);
    await rm(join(root, "CLAUDE.md"), { recursive: true });
    await upgradeKnowledgeBase(root);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("@AGENTS.md\n");
  });

  it("refresh only managed content", async () => {
    await initKnowledgeBase(root);
    const original = await readFile(join(root, "AGENTS.md"), "utf8");
    const blockStart = original.indexOf(BEGIN_GLIN);
    const edited = original.slice(0, blockStart) + `${BEGIN_GLIN}\n<!-- glin-version: 0.0.0 -->\nold block\n${END_GLIN}`;
    await writeFile(join(root, "AGENTS.md"), edited + "\nHuman footer.");
    await writeFile(join(root, "CLAUDE.md"), "Custom\r\n@AGENTS.md\r\n");
    await writeFile(join(root, ".gitignore"), "private/\n.claude/skills/\n.agents/skills/\n.glin/work/\n");
    await mkdir(join(root, ".pi"));
    await writeFile(join(root, ".pi", "SYSTEM.md"), "Legacy instructions");
    await mkdir(join(root, ".agents", "skills", "custom"), { recursive: true });
    await writeFile(join(root, ".agents", "skills", "custom", "SKILL.md"), "Custom skill");
    vi.spyOn(console, "error").mockImplementation(() => {});
    await upgradeKnowledgeBase(root);
    const upgraded = await readFile(join(root, "AGENTS.md"), "utf8");
    expect(upgraded).toBe(original.trimEnd() + "\nHuman footer.");
    await upgradeKnowledgeBase(root);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe(upgraded);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("Custom\r\n@AGENTS.md\r\n");
    expect(await readFile(join(root, ".gitignore"), "utf8")).toBe("private/\n.claude/skills/\n.agents/skills/\n.glin/work/\n");
    expect(await readFile(join(root, ".pi", "SYSTEM.md"), "utf8")).toBe("Legacy instructions");
    expect(await readFile(join(root, ".agents", "skills", "custom", "SKILL.md"), "utf8")).toBe("Custom skill");
  });

  it("require upgrade markers", async () => {
    await writeFile(join(root, "AGENTS.md"), "Human only\n");
    await expect(upgradeKnowledgeBase(root)).rejects.toThrow(/missing.*markers/);
    expect(await readdir(root)).toEqual(["AGENTS.md"]);
    expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe("Human only\n");

    await writeFile(join(root, "AGENTS.md"), `${BEGIN_GLIN}\nno end\n`);
    await expect(initKnowledgeBase(root)).rejects.toThrow(/malformed/);
    await writeFile(join(root, "AGENTS.md"), `${END_GLIN}\n${BEGIN_GLIN}\n`);
    await expect(initKnowledgeBase(root)).rejects.toThrow(/malformed/);
    expect(await readdir(root)).toEqual(["AGENTS.md"]);
  });
});
