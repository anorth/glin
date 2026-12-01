# AGENTS.md — «Knowledge Base Name»

<!--
This file is yours outside the delimited glin-managed block at the bottom.
Fill in the «placeholders» and grow the human-owned sections as the KB develops.
`glin upgrade` may refresh only the BEGIN/END GLIN block; it never overwrites
anything above those markers.
-->

## Topic, purpose, scope

- **Topic:** «e.g. education technology research — evidence and theory on teaching and learning»
- **Purpose:** «what you use it for — e.g. planning and informing independent edtech research projects»
- **Scope:** «the boundary that decides whether a new source belongs here»

## How this wiki is organized

«Start open. As structure emerges in `wiki/`, describe it here so the agent keeps
to it — the main groupings, where different kinds of node live, any conventions
particular to this subject. Leave this blank while the shape is still settling.»

## Frontmatter extensions

«Any keys or vocabularies specific to this KB, beyond the core schema in the
glin-managed block below — e.g. a controlled `tags` list, or an `evidence_level` /
`study_type` key for research nodes. Optional; omit until you need it.»

## Source-image handling

«Policy for images that arrive with a source: reference them in place under
`raw/…/images/` (lazy), or copy the ones actually used into `assets/` and repoint
(eager). Eager is the default, and what `glin extract finish` does, so `raw/` stays
severable — e.g. before evicting heavy originals.»

Default: «eager»

## Key sources

«An evolving inventory of the important sources or publications this KB draws on —
orientation for both the agent and you. Grow it as you ingest.»

## Working notes

«Open questions, things to watch for, naming quirks, ideas for articles to write
or connections to explore. Scratch space that persists with the KB.»

<!-- BEGIN GLIN -->
<!-- glin-version: {{GLIN_VERSION}} {{GLIN_STAMP}} -->

## Working with this knowledge base

You maintain a personal knowledge base as files on disk, usually versioned with git.
Do the reading, writing, and reorganizing with the user; favor reversible edits over permission requests.
Reserve caution for irreversible operations such as deleting originals or destructive bulk rewrites.
Human-owned sections outside this block describe this KB's topic and conventions.
Do not edit between these markers: `glin upgrade` regenerates the block.
Load the `glin` skill for procedures.

### Three tiers and layout

This KB follows [Open Knowledge Format (OKF) v0.1](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md),
extended by glin. The root `index.md` declares `okf_version: "0.1"`.

- **`raw/`** — immutable fetched originals: HTML with localized images, PDFs, and other media.
  Archives usually live at `<domain>/[<group>/]<slug>/`, with `meta.json` and `index.html` or `document.pdf`.
  There can be many archives and many files per archive; use targeted globs and patterns to limit traversal output.
  Never edit originals. Derived prose cites source nodes rather than raw files.
- **`sources/`** — faithful markdown extractions, one node per article, paper, or episode.
  Preserve main content and drop noise; never rewrite or editorialize.
  Group by publication, domain, or author, nesting only as the material needs.
  Treat sources as read-only cite targets; improve one by re-extracting its raw archive through the glin skill.
- **`wiki/`** — the fluid working space, built from sources, conversations, or direct writing.
  Build and reorganize freely; the human-owned sections describe its evolving organization.

`assets/` holds pooled media; `index.md` is top-level navigation.
`AGENTS.md` holds these conventions; `CLAUDE.md` imports them for Claude Code.
`chats/` may hold discussion logs or summaries when useful.
Immutability follows **location**, not type: preserve `raw/` and `sources/`; freely maintain `wiki/`.
Use glin and its skill to fetch and extract; do not create or reorganize archived material by hand.

### Nodes, types, and frontmatter

Every concept is a markdown file with YAML frontmatter: `type`, `title`, and `description` are required.
A node without a good `description` is invisible to navigation.
Its concept ID is the path with `.md` removed, e.g. `wiki/methodology/effect-sizes`.

- **Sources:** `type` is a descriptive content kind in Title Case — `Article`, `Paper`, `Podcast`, `Video`, `Post`, etc.
  Also require `resource` (canonical URL), `fetched` (YYYY-MM-DD), and `raw` (archive path);
  `author` and `publication` are optional.
- **Wiki:** `type: Wiki`, with `timestamp` (YYYY-MM-DD of last meaningful change); `tags` is optional.

Human-owned frontmatter extensions are fine; tools ignore unrecognized keys.
`index.md` and optional `log.md` are reserved at every level, never concept nodes.
Do not give them concept frontmatter.

### Links and provenance

Use readable markdown links with **KB-root absolute paths**, e.g. `[effect sizes](/wiki/methodology/effect-sizes.md)`.

- Cite sources from wiki nodes under a `# Citations` heading at the foot, preferably numbered:
  `[1] [Title](/sources/example.com/page.md)`.
  Cite rather than paste source content; never attribute a claim the source does not support.
- Cross-link wiki or source nodes inline with the same link form.
- When moving or renaming a node, repair every inbound link and citation.

### Navigation and retrieval

Navigate structurally: start with directory `index.md` maps and descriptions, follow links,
then read the specific nodes needed. Use grep and `glin search` for focused retrieval.
Search scans source and wiki bodies and frontmatter; there is no search-index file to read.

Index listings are derived from frontmatter descriptions:

```markdown
* [Title](<url>) - description
```

Do not hand-edit listings; run `glin index` (alias `reindex`) after adding, moving, or removing nodes.
Prose above listings is yours: glin preserves it and rolls the first prose line up to the parent.
Only root `index.md` carries frontmatter (`okf_version` and nothing else); subdirectory indexes carry none.

### Media and assets

Use Mermaid fenced blocks for diagrams, LaTeX math for formulas, and markdown tables for small tables.
Real images and figures belong in pooled `assets/`, referenced by KB-root absolute paths such as `/assets/abcd123.png`.
Pooling keeps references stable across moves and deduplicates files.
Source-image policy (reference localized images under `raw/` or adopt them into `assets/`) is per-KB above.

### glin commands

Run commands from the KB root. Here, `glin <cmd>` is shorthand for:

```sh
{{GLIN_COMMAND}} <cmd>
```

Use each command's `--help` for options, and the `glin` skill for detailed procedures.

- `glin fetch <url>` archives a page with localized images, or a PDF, into `raw/`.
  PDFs linked from HTML are listed in `linkedMedia`; fetch those URLs separately.
- `glin extract prepare <archive> <output>` stages an extraction job from `raw/` for an agent.
- `glin extract finish <workDir>` builds frontmatter, adopts images, and writes the source after the agent writes body and fields.
  Follow the glin skill's extraction procedure for the middle step.
- `glin read <url>` prints cleaned content without writing files; use for listings you only need to inspect.
- `glin web-search <query>` discovers URLs via Exa when harness search is unavailable.
  Use snippets for triage only; fetch selected URLs rather than archiving snippets.
- `glin search "<query>"` searches sources and wiki, with a markdown listing or `--json` output.
  The default is case-insensitive AND of literal terms; quote the query.
- `glin index` (`reindex`) regenerates navigation after node changes.
- `glin init [directory]` creates a KB; `glin upgrade [directory]` updates the installed skill, then refreshes this block and supporting instruction files.
  If glin warns that this KB was stamped by an older version, or that its stamped files differ, run `glin upgrade`.

<!-- END GLIN -->
