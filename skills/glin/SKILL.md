---
name: glin
description: >-
  Build and maintain a local glin knowledge base: set up or upgrade a KB,
  discover and fetch articles or PDFs, extract archived sources, search sources
  and wiki pages, and regenerate navigation indexes.
  Use for collecting research and working with raw/, sources/, wiki/, and assets/.
---

# glin

glin supplies the mechanical tools for a local, file-based knowledge base.
The harness supplies the agent; follow the KB's `AGENTS.md` for its conventions.

## Invocation

Throughout these instructions, `glin <cmd>` means:

```sh
node <skill-dir>/scripts/glin.mjs <cmd>
```

Replace `<skill-dir>` with the directory containing this `SKILL.md`.
Run commands from the KB root.
For another directory, use `--base-dir <kb-root>` with fetch, extract, search, and index;
init and upgrade take a positional directory instead.
Node.js 22.19 or newer is required; no package installation is needed.
Use `glin --help` and `glin <cmd> --help` for command options.

When glin warns `this KB was stamped by glin X; run glin upgrade`,
or `this KB's stamped files differ from this glin; run glin upgrade`, run `glin upgrade`.
That updates the installed skill and refreshes the KB's stamped files.
`glin upgrade --skip-skill-update` refreshes stamped files without running the skill installer.

If init fails part-way, fix access to the reported path, then rerun `glin init`.
Init safely completes missing setup and refreshes stamped files while preserving human-owned content.
If upgrade's stamping step fails, fix access and rerun `glin upgrade`.

## Routing

Read the relevant procedure before starting.
If `PI_CODING_AGENT` is set, read [pi.md](pi.md).

| Task | Procedure or command |
| --- | --- |
| Fetch, grab, add or save articles/PDFs, or select articles from an index page | [fetch.md](fetch.md) |
| Discover sources for a topic without a URL | [discover.md](discover.md) |
| Extract archived material into sources/ | [extract.md](extract.md) |
| Set up a KB | `glin init [directory]` |
| Refresh the installed skill and a KB's glin conventions | `glin upgrade [directory]` |
| Search sources/ and wiki/ | `glin search "<query>"` |
| Regenerate navigation after changing nodes | `glin index` (alias `reindex`) |

Fetching archives originals into `raw/`; by default, follow with extraction into `sources/` and `glin index`.
Skip extraction when the user asks only to fetch, archive or download, or explicitly says not to extract.
Use `glin read` for pages you only need to inspect, such as listings.
