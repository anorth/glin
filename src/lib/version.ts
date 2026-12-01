import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packagePath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "package.json");
const parsed = JSON.parse(readFileSync(packagePath, "utf8")) as { version: string };

/** One version string. The bundle replaces this module with the string alone. */
export const GLIN_VERSION: string = parsed.version;
