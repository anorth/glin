---
name: glin
description: >-
  Build or maintain a glin KB: setup and upgrade, collecting (discover, fetch),
  extracting, searching and indexing. Use in a glin KB when the user asks to fetch,
  add or save a URL, or to read a URL into the KB, and for anything writing to raw/
  or sources/, or using glin's tools. Writing and organizing wiki/ needs only the KB's AGENTS.md.
---

# glin

## What glin is for

glin provides the mechanical steps for a local, file-based knowledge base.
You do the reading, writing and judgment.
The KB's `AGENTS.md` holds the conventions for every edit. This skill holds workflow and procedures.
Read the relevant procedure before starting. If `PI_CODING_AGENT` is set, also read [pi.md](pi.md).

## Workflow

1. **Collect.** Discover sources with [discover.md](discover.md), or collect supplied URLs with [fetch.md](fetch.md).
   Use `glin read` to inspect pages such as listings without archiving them.
   Archives live at `raw/<domain>/[<group>/]<slug>/`, with `meta.json` and `index.html` or `document.pdf`.
2. **Extract by default.** After fetching, follow [extract.md](extract.md) to create sources and regenerate indexes.
   Skip extraction only when the user says not to extract, for example "just archive it" or "don't extract".
3. **Curate.** Write and organize `wiki/` following `AGENTS.md`, then run `glin index`.
4. **Answer questions.** Navigate directory indexes and descriptions, follow links, and read the nodes needed.
   Use `glin search "<query>"` for focused retrieval.

## Setup and maintenance

### Set up a KB

Run `glin init [directory]`, then read the KB's `AGENTS.md`.
If it has no `«placeholders»`, setup is complete; ask no setup questions.
Otherwise, ask one short round for missing topic, purpose and scope, optionally including key sources or first URLs.
Use anything already supplied in the request; do not ask again or wait for optional sources.
Edit only the human-owned part so no `«placeholders»` remain, including a brief name based on the topic in the title.
Write a short paragraph each under "Topic", "Purpose" and "Scope".
Under "How this wiki is organized", write one line saying no structure is fixed yet
and that main groupings are recorded here as they emerge in `wiki/`.
Under "Key sources", record the user's sources or leave the body empty.
Do not ask about extraction models during setup; [extract.md](extract.md) governs that choice at extraction time.
If the user offered URLs, you may continue with [fetch.md](fetch.md).

### Upgrade and recover

Run `glin upgrade [directory]` to update the installed skill and refresh the managed block and supporting files.
Do this when glin warns about the stamp version or stamped files.
`glin upgrade --skip-skill-update` refreshes stamped files without running the skill installer.

If init fails part-way, fix access to the reported path, then rerun `glin init`.
Init safely completes missing setup and refreshes stamped files while preserving human-owned content.
If upgrade's stamping step fails, fix access and rerun `glin upgrade`.

## Invocation

The skill must be installed at `.agents/skills/glin` in the KB.
From the KB root, `glin <cmd>` means:

```sh
node .agents/skills/glin/scripts/glin.mjs <cmd>
```

Node.js 22.19 or newer is required; no package installation is needed.
Use `glin --help` and `glin <cmd> --help` for options.
If `scripts/glin.mjs` is missing, tell the user glin isn't installed or set up properly.
Suggest `npx skills add anorth/glin`, then `glin init`; do not fetch or extract by other means.
