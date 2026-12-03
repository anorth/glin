# AGENTS.md — «Knowledge Base Name»

<!--
This file is yours outside the delimited glin-managed block at the bottom.
`glin upgrade` may refresh only the BEGIN/END GLIN block; it never overwrites
anything above those markers.
-->

## Topic

«A short paragraph on what this KB is about, e.g. evidence and theory on teaching and learning.»

## Purpose

«A short paragraph on what you use it for, e.g. planning and informing independent research projects.»

## Scope

«A short paragraph on the boundary that decides whether a new source belongs here.»

## How this wiki is organized

«Start open. As structure emerges in `wiki/`, describe it here so the agent keeps
to it — the main groupings, where different kinds of node live, any conventions
particular to this subject.»

## Key sources

«An evolving inventory of the important sources or publications this KB draws on —
orientation for both the agent and you. Grow it as you ingest.»

<!-- BEGIN GLIN -->
<!-- glin-version: {{GLIN_VERSION}} {{GLIN_STAMP}} -->

## Working with this knowledge base

Maintain this personal KB as files, usually versioned with git. Read, write and reorganize with the user;
favor reversible edits over permission requests. Reserve caution for deleting originals or destructive bulk rewrites.
Human-owned sections describe this KB. Do not edit this block; `glin upgrade` regenerates it.
Pure wiki gardening needs only these conventions. For raw/, sources/, setup, upgrade or tools, load `.agents/skills/glin/SKILL.md`.
If that skill or its `scripts/glin.mjs` is missing, tell the user glin isn't installed or set up properly;
suggest `npx skills add anorth/glin`, then `glin init`. Do not fetch or extract by other means.

### Three tiers and layout

This KB follows [Open Knowledge Format (OKF) v0.1](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md), extended by glin.

- **`raw/`** — immutable originals: HTML with localized images, PDFs, other media. Never edit originals; cite sources instead.
- **`sources/`** — faithful markdown, one node per article, paper or episode. Preserve main content; drop noise, never editorialize.
  Read-only: re-extract to improve. Fetch and extract through glin and its skill; never create or reorganize archives by hand.
- **`wiki/`** — fluid working space from sources, conversations or direct writing. Reorganize freely.

Immutability follows location, not type; human-owned sections describe wiki organization.
`assets/` pools media; `index.md` navigates; `AGENTS.md` holds conventions; `CLAUDE.md` imports them; `chats/` may hold discussions.

### Nodes, types, and frontmatter

Every concept is markdown with required YAML `type`, `title`, `description`. A good description makes it visible to navigation.
Its ID is its path minus `.md`, e.g. `wiki/methodology/effect-sizes`.

- **Sources:** `type` is a Title Case content kind (`Article`, `Paper`, `Podcast`, `Video`, `Post`, etc.);
  also `resource` (canonical URL), `fetched` (YYYY-MM-DD), `raw` (archive path); optional `author`, `publication`.
- **Wiki:** `type: Wiki`, `timestamp` (YYYY-MM-DD of last meaningful change); optional `tags`.

Tools ignore human-owned frontmatter extensions. `index.md` and optional `log.md` are reserved at every level; no concept frontmatter.

### Links and provenance

Use readable markdown links with KB-root absolute paths, e.g. `[effect sizes](/wiki/methodology/effect-sizes.md)`.

- Cite sources at the foot of wiki nodes under `# Citations`, preferably numbered: `[1] [Title](/sources/example.com/page.md)`.
  Cite rather than paste; never attribute unsupported claims.
- Cross-link wiki or source nodes inline with the same form.
- Repair every inbound link and citation when moving or renaming nodes.

### Navigation and retrieval

Start with directory `index.md` maps and descriptions, follow links, then read needed nodes; use grep and `glin search`.
Search scans source/wiki bodies and frontmatter; no search-index file to read.
Never hand-edit listings, derived from frontmatter descriptions. Prose above them is yours; its first line rolls up to the parent.
Only root `index.md` has frontmatter (`okf_version: "0.1"` only); subdirectory indexes have none.

### Media and assets

Use Mermaid fences for diagrams, LaTeX math for formulas, markdown tables for small tables.
Images and figures use pooled `assets/` with KB-root absolute paths, e.g. `/assets/abcd123.png`; pooling stabilizes links across moves and deduplicates files.

### Tools

From the KB root, `glin <cmd>` means `{{GLIN_COMMAND}} <cmd>`.

- `glin search "<query>"`: case-insensitive AND of literal terms; quote queries. Markdown listing or `--json`.
- `glin index` (alias `reindex`): regenerate navigation after adding, moving or removing nodes.

If glin warns about the stamp version or stamped files, run `glin upgrade`.
<!-- END GLIN -->
