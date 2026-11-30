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
For another directory, use `--base-dir <kb-root>` with fetch, search, and index;
init and upgrade take a positional directory instead.
Node.js 22.19 or newer is required; no package installation is needed.
Use `glin --help` and `glin <cmd> --help` for command options.

When glin warns `this KB was stamped by glin X; run glin upgrade`, run `glin upgrade`.

## Routing

Read the relevant procedure before starting:

| Task | Procedure or command |
| --- | --- |
| Fetch an article/PDF URL, or select articles from an index page | [fetch.md](fetch.md) |
| Discover sources for a topic without a URL | [discover.md](discover.md) |
| Extract archived material into sources/ | Currently requires the glin Pi extension; see [the extraction procedure](templates/skills/extract/SKILL.md) |
| Set up a KB | `init [directory]` via the checkout's script (see below) |
| Refresh a KB's glin conventions | `upgrade [directory]` via the checkout's script (see below) |
| Search sources/ and wiki/ | `glin search "<query>"` |
| Regenerate navigation after changing nodes | `glin index` (alias `reindex`) |

Init and upgrade still stamp the Pi extension in this release.
Run them with `node <glin-checkout>/skills/glin/scripts/glin.mjs init [directory]`
or `node <glin-checkout>/skills/glin/scripts/glin.mjs upgrade [directory]`.
An installed skill copy cannot locate the checkout's extension.

Fetching archives originals into `raw/`; extraction into `sources/` is a separate step.
Use `glin read` for pages you only need to inspect, such as listings.
