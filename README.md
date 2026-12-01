# glin

Agent skills and tooling for building local, LLM-curated knowledge bases.
A `glin` binary does the mechanical work — fetching, indexing, search, extraction bookkeeping.
A skill invoked by the user's agent harness (e.g. Claude Code or Codex; Pi is best-effort) describes the knowledge base conventions and workflows.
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

Select Claude Code and/or Codex when the installer asks, and keep the default (symlink) install mode:
the skill lives once in `.agents/skills/glin`, with `.claude/skills/glin` a symlink to it.
Open Claude Code or Codex in that directory and ask it to set up a glin knowledge base.
The agent runs the bundled script: `node .agents/skills/glin/scripts/glin.mjs init`
(see `init --help` for what it creates).

To update later, ask the agent to run `glin upgrade`.
It updates the installed skill and refreshes the files `init` stamped, leaving your own content alone.

See `AGENTS.md` for architecture and conventions.

## Development

```bash
npm ci
npm run build      # bundle to skills/glin/scripts/glin.mjs
npm test
npm run lint
npm run typecheck
npm run check-bundle   # compares against the staged bundle: git add skills/glin/scripts/glin.mjs first
```

`npm run dev` rebuilds the bundle on change.
Run the CLI with `node skills/glin/scripts/glin.mjs`.
