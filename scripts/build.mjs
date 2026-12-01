import { readFileSync } from "node:fs";
import { build, context } from "esbuild";

const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const options = {
  entryPoints: ["src/cli.ts"],
  outfile: "skills/glin/scripts/glin.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22.19",
  // CommonJS dependencies still require Node built-ins inside the ESM bundle.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  plugins: [{
    name: "glin-version",
    setup(build) {
      build.onLoad({ filter: /[\\/]src[\\/]lib[\\/]version\.ts$/ }, () => ({
        contents: `export const GLIN_VERSION = ${JSON.stringify(version)};\n`,
        loader: "ts",
      }));
    },
  }],
};

if (process.argv.includes("--watch")) {
  const watcher = await context(options);
  await watcher.watch();
} else {
  await build(options);
}
