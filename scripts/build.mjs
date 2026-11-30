import { build, context } from "esbuild";

const options = {
  entryPoints: ["src/cli.ts"],
  outfile: "skills/glin/scripts/glin.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22.19",
  // CommonJS dependencies still require Node built-ins inside the ESM bundle.
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
};

if (process.argv.includes("--watch")) {
  const watcher = await context(options);
  await watcher.watch();
} else {
  await build(options);
}
