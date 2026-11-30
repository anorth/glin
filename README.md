# glin

Command-line tool for building local, LLM-curated knowledge bases.
glin does the mechanical work — fetching, indexing, search, extraction bookkeeping —
and runs as a skill inside the user's harness (Claude Code or Codex).
The harness does the reading, writing, and curation.

This repo is the **tool**. Knowledge bases are separate directories.

Inspired by Karpathy: https://x.com/karpathy/status/2039805659525644595

## Requirements

Node.js 22.19 or later.

## Set up a knowledge base

```bash
mkdir my-kb && cd my-kb && git init
npx skills add anorth/glin
```

Select Claude Code and/or Codex when the installer asks.
Open Claude Code or Codex in that directory and ask it to set up a glin knowledge base.
The agent runs the bundled script: `node <skill-dir>/scripts/glin.mjs init`.
That creates `raw/`, `sources/`, `wiki/`, `assets/`, and `index.md`;
the managed block in `AGENTS.md`; a `CLAUDE.md` that imports it;
`.gitignore` entries for the installed skill and `.glin/work/`;
and the extractor agent definitions.

See `AGENTS.md` for architecture and conventions.

## Development

```bash
npm ci
npm run build      # bundle to skills/glin/scripts/glin.mjs
npm test
npm run lint
npm run check-bundle
```

`npm run dev` rebuilds the bundle on change.
Run the CLI with `node skills/glin/scripts/glin.mjs`.
