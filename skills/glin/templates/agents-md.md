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
[okf]: https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md

## Working with this knowledge base

Maintain this personal knowledge base as files, usually versioned with git.
Read, write and reorganize with the user, favoring reversible edits over permission requests.
Reserve caution for irreversible operations such as deleting originals or destructive bulk rewrites.
Human-owned sections describe this KB's topic and conventions, including the organization of `wiki/`.
Do not edit this block because `glin upgrade` regenerates it.
Writing and organizing `wiki/` needs only these conventions.
For `raw/`, `sources/`, setup, upgrades or tools, load `.agents/skills/glin/SKILL.md`.
A request to fetch, add or save a URL, or to read a URL into this knowledge base, adds that page by loading `.agents/skills/glin/SKILL.md` and following its fetch procedure, rather than by the harness's web-fetch tool or subagent.
Asking what a page says without adding it may use the harness's web-fetch tool.
If the skill or its `scripts/glin.mjs` is missing, tell the user glin isn't installed or set up properly.
Suggest `npx skills add anorth/glin`, then `glin init`, and do not fetch or extract by other means.

### Three tiers and layout

This KB follows [Open Knowledge Format (OKF) v0.1][okf], extended by glin.

- **`raw/`** holds immutable originals, including HTML with localized images, PDFs and other media.
  Never edit originals, and cite source nodes rather than raw files.
- **`sources/`** holds a faithful extraction per article, paper or episode, preserving main content and dropping noise.
  Keep sources as read-only cite targets without rewriting or editorializing, and re-extract to improve them.
- **`wiki/`** is the working space you can freely build and reorganize from sources, conversations and direct writing.

Immutability follows location, not type.
Fetch and extract through glin and its skill rather than creating or reorganizing archives by hand.
`assets/` pools media, root `index.md` provides navigation, and `chats/` may hold discussion logs or summaries.
`AGENTS.md` holds conventions that `CLAUDE.md` imports for Claude Code.

### Nodes, types, and frontmatter

Every concept is a markdown file with required YAML `type`, `title` and a good `description` for navigation.
Its concept ID is its path without `.md`, such as `wiki/methodology/effect-sizes`.
Sources use a Title Case content kind for `type`, such as `Article`, `Paper`, `Podcast`, `Video` or `Post`.
Sources also require `resource` (canonical URL), `fetched` (YYYY-MM-DD) and `raw` (archive path).
The source fields `author` and `publication` are optional.
Wiki pages use `type: Wiki` and `timestamp` (YYYY-MM-DD of the last meaningful change), with optional `tags`.
Human-owned frontmatter extensions are fine, and tools ignore unrecognized keys.
`index.md` and optional `log.md` are reserved at every level and must not have concept frontmatter.

### Links and provenance

Use readable markdown links with KB-root absolute paths, like `[effect sizes](/wiki/methodology/effect-sizes.md)`.
Place citations at the foot of wiki pages under `# Citations`, preferably `[1] [Title](/sources/example.com/page.md)`.
Cite sources rather than paste their content, and never attribute a claim they do not support.
Cross-link wiki and source nodes inline, and repair every inbound link and citation when moving or renaming a node.

### Navigation and retrieval

Start with directory `index.md` maps and descriptions, follow links, then read the nodes needed.
Use grep or `glin search` to scan source and wiki bodies and frontmatter directly without a search-index file.
Do not hand-edit index listings because glin generates them from frontmatter descriptions.
Prose above listings is yours, and glin preserves it and rolls its first line up to the parent.
Only root `index.md` carries frontmatter, containing `okf_version: "0.1"` and nothing else.

### Media and assets

Use Mermaid fenced blocks for diagrams, LaTeX math for formulas, and markdown tables for small tables.
Put images and figures in pooled `assets/`, referenced by KB-root absolute paths such as `/assets/abcd123.png`.
Pooling keeps references stable across moves and deduplicates files.

### Tools

From the KB root, `glin <cmd>` means `{{GLIN_COMMAND}} <cmd>`.
Quote `glin search` queries to match all literal terms case-insensitively, with markdown listing or `--json` output.
Run `glin index` (alias `reindex`) after adding, moving or removing nodes to regenerate navigation.
If glin warns about the stamp version or stamped files, run `glin upgrade`.
<!-- END GLIN -->
