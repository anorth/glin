# glin — Design & Decisions

*Internal design record. This document captures the goals, architecture, and
design decisions behind glin so that development can continue with full context.
It is written to be self-contained — the key conventions are restated here — but
where it disagrees with the KB templates under `skills/glin/templates/`
or the source code, those are authoritative and this record
should be updated to match. It is expected to evolve.*

---

## 1. What glin is

glin is an agent skill and command-line tool for building **local, LLM-curated knowledge bases**. A
knowledge base (KB) is a directory of plaintext files — mostly markdown — plus
media, which an LLM agent reads, writes, and reorganizes on the human's behalf.

glin itself is deliberately small. It provides the *mechanical* primitives an
agent calls (fetching pages, staging extraction, regenerating indexes, searching);
the agent runs inside the user's existing harness (Claude Code, Codex, Pi, …), and
skills supply its judgment. glin does not contain an agent loop.

The approach is inspired by Andrej Karpathy's practice of using LLMs to "compile" a
wiki of markdown files from raw source documents, then querying and extending it
with an agent and viewing it in Obsidian. A key observation from that practice
shapes glin: at the ~100-article scale, this needs **no fancy RAG** — the LLM can
maintain index files and per-document summaries and simply read the files it
needs.

---

## 2. Goals & motivation

The purpose is to support independent research projects by gathering a large body
of research, evidence, and opinion on a topic into one curated, queryable place.
Each project gets its own KB.
The first user is the author; the tool should be good enough to recommend to technically capable friends.

Requirements that shaped the whole design:

- **Local and under the user's control.** The data lives as files in a single
  directory hierarchy on the user's machine, and the tooling works primarily with
  those files on disk. This rules out closed consumer tools like Notion, which
  can't be bent to arbitrary tooling.
- **LLM-curated.** The heavy lifting of extracting, summarizing, organizing, and
  synthesizing is done by LLMs, not brittle heuristic code.
- **Scales structurally.** An early trial of OpenKB
  (github.com/VectifyAI/OpenKB) produced a *flat* structure for both sources and
  concepts, which doesn't scale (among other shortcomings).
  glin is hierarchical from the start, with index files summarizing content beneath them.
- **Works in the user's own harness, on their subscription.** Users already pay for
  Claude Code or Codex and prefer them; glin must not require a particular agent or API keys.

---

## 3. Guiding principles

These themes recur throughout and explain most individual decisions:

- **Plaintext-first.** Markdown/text on disk is the canonical format. It diffs
  cleanly in git, greps well, is portable across tools, and — most importantly —
  is what LLM agents read and write most reliably. Richer render targets (HTML,
  slides) are *outputs*, not the source of truth.
- **The LLM owns the wiki.** The agent does almost all reading, writing, and
  reorganizing; the human rarely edits files directly.
- **Code does the mechanical work; the LLM does the judgment work.** This boundary
  is strict and load-bearing (see §5.3).
- **Structural retrieval, not vector RAG.** Navigate by indexes, summaries, links,
  backlinks, grep, and a search tool. No vector database is assumed at this scale.
- **git is the safety net.** Everything is plaintext and versioned, so any change
  is reversible. This licenses a posture of *acting over asking* when an operation
  is reversible, reserving caution for irreversible ones.
- **Convention over configuration.** Hardcode sensible structure; introduce
  configuration only when a real second case needs to differ.
- **Make room for the future; defer building it.** Design seams that anticipate
  later capabilities (media fetching, embedding search) without building them now.
- **Everything downstream is regenerable from the tier above it.** This is the
  backbone of the data model's integrity.

---

## 4. The knowledge base data model

### 4.1 Three tiers

A KB has three layers; each is a projection of the one above and can be
regenerated from it.

1. **raw/** — the immutable archive. Fetched material exactly as retrieved: HTML
   (with image references localized), PDFs, images, and transcripts of audio or
   video. Never edited. Keeping raw makes extraction *reproducible and improvable*:
   if the extraction prompt improves later, re-run it against raw rather than
   re-fetching the web (which may have changed or vanished). Raw may become
   evictable later for heavy media (see §10).
2. **sources/** — faithful clean extractions. One markdown node per article,
   paper, or episode: the main content preserved faithfully, noise (nav, ads,
   boilerplate) dropped. Sources are near-immutable and **cite-only** — never
   rewritten or editorialized; the only reason to change one is to re-extract it
   from its raw original.
3. **wiki/** — the fluid working knowledge space, built and reorganized freely.
   Content may derive from sources, from conversations, or be written directly. It
   has **no mandated internal organization** — deliberately. We resisted baking in
   a concept-oriented structure (as OpenKB and some framings assume); the wiki's
   shape is per-KB and expected to change as understanding grows.

Future top-level directories may be added in the future, e.g. a **chats/** directory for chat transcripts.

### 4.2 Knowledge base directory layout

A knowledge base is structured as follows:

```
<kb-root>/
  AGENTS.md      per-KB conventions (human-owned outside a glin-managed block)
  CLAUDE.md      imports AGENTS.md for Claude Code
  raw/           immutable fetched originals
  sources/       faithful extractions          (type: a content kind, e.g. Article)
  wiki/          working knowledge space       (type: Wiki)
  assets/        pooled media store
  index.md       top-level navigation index
```

Plus the installed skill (gitignored); see §5.

This skeleton is invariant; the tools assume it. `sources/` mirrors the shape of
the material — a publication gets a directory with its posts beneath it; an
institution with several publications nests a level deeper; a standalone paper
sits directly in `sources/`. Depth is variable, used only as far as the material
needs.

### 4.3 Node types & immutability

Every markdown node declares `type` in its frontmatter, following OKF's model
where `type` names *what a concept is* and consumers tolerate unknown values:

- **Source nodes** carry a descriptive content kind — `Article`, `Paper`,
  `Podcast`, `Video`, `Post`, `Thread`, `Report`, etc. (Title Case, open
  vocabulary). Today extraction sets it from the archive kind: HTML yields `Article`, PDF yields `Paper`.
- **Wiki nodes** carry `type: Wiki`. (We keep the neutral label `Wiki` rather than
  `derived`/`concept`: wiki content isn't necessarily derived-from-sources — it can
  originate from the human or a chat — and isn't necessarily concept-organized.)

**Immutability is location-based, not type-based.** Anything under `sources/` is
faithful and cite-only — never mutate its content; the only reason to change one is
to re-extract it from its raw original. Anything under `wiki/` is fluid and freely
maintained. An earlier draft overloaded `type: source|wiki` to carry this, but the
directory already implies it, so mutability now keys off **location** and any tool
check uses the path (not `type === "source"`), leaving `type` free to describe the
source kind.

### 4.4 Frontmatter

Every node opens with YAML frontmatter. Required on every node: `type`, `title`,
`description`. A node without a good `description` is effectively invisible,
because indexes and navigation are built from descriptions. (`description`
replaces the earlier `summary`, matching OKF.)

- **Source nodes** additionally carry: `resource` (the canonical source URL —
  OKF's `resource`, replacing `source_url`), `fetched` (YYYY-MM-DD retrieval date;
  a glin extension kept because retrieval time is distinct from last-modified),
  `raw` (path to the archived original; glin extension), and optional `author` and
  `publication`.
- **Wiki nodes** additionally carry: `timestamp` (date of last meaningful change,
  `YYYY-MM-DD` — a valid ISO 8601 date; OKF's `timestamp`, replacing `updated`.
  OKF's examples use a full datetime, but we keep date-only for consistency with
  `fetched`) and optional `tags`.

There is no `id` field and no `cites` field (see §4.5 and §4.6).

Example source node:

```yaml
---
type: Article
title: "Visible Learning: The Sequel"
author: John Hattie
publication: …
resource: https://…
fetched: 2026-06-14
raw: raw/…/
description: >
  Meta-synthesis updating effect sizes across influences on achievement.
---
```

Example wiki node:

```yaml
---
type: Wiki
title: Effect Sizes in Education Research
tags: [methodology, meta-analysis]
timestamp: 2026-06-20
description: >
  What effect sizes mean, why 0.4 became a benchmark, and key critiques.
---
```

The schema is a superset of OKF v0.1 (required `type`; recommended
`title`/`description`/`resource`/`tags`/`timestamp`) plus glin extensions
(`fetched`, `raw`, `author`, `publication`). It stays **additively extensible**: a
KB may define extra keys or vocabularies in its `AGENTS.md`, and the tools ignore
keys they don't recognize, so extension is safe.

### 4.5 Identity & naming

A node's identity is its **file path** (OKF's Concept ID = the path with `.md`
removed); there is no separate `id` field. Source filenames are human and
title-derived; wiki files are named for their subject and organized freely.
Because identity is the path, moving or renaming a node changes its identity, so
inbound references must be repaired on move (§4.6) — a workflow guarantee rather
than a stable-handle indirection. Sources (the main reference targets) are
near-immutable and rarely renamed, so this is cheap in practice; a broken-link
check (future `doctor`) would backstop it.

### 4.6 Links & provenance

All links are markdown links with readable display text and **kb-root absolute
paths**, e.g. `[effect sizes](/wiki/methodology/effect-sizes.md)` — the form OKF
calls bundle-relative (leading `/`) and Obsidian also supports, chosen over
Obsidian-specific `[[wikilinks]]` for portability across agents and tools.

- **Citations (wiki → source)** are the provenance spine: markdown links to source
  nodes collected under a `# Citations` heading at the foot of the node (OKF §8).
  The agent must never invent a citation or attribute a claim to a source that
  doesn't support it. Provenance is derived by scanning these links — there is no
  `cites` frontmatter and no ids. `# Citations` is a **wiki-node, curation-time**
  concern: a freshly extracted source carries no citations — its own provenance is
  its `resource` URL, so `extract` never emits the section. glin's `sources/` is
  exactly OKF's blessed "references/ subdirectory that mirrors external material as
  first-class concepts" (§8), so a wiki citation is just a bundle-relative link
  into `sources/`.
- **Cross-links (wiki ↔ wiki, source ↔ source)** are the same markdown links, used
  inline to express general relationships.

**Link integrity is a workflow guarantee, not a format property.** When a node is
moved or renamed, repairing every inbound link/citation is part of the move, not
an optional follow-up — because the agent edits files outside any editor's
link-repair machinery. A backlinks index would make this fast and double as a
navigation aid, but it is a **regenerable cache**; the inline links in the files
are always the source of truth.

### 4.7 Indexes

There are two unrelated things called "index"; keep them distinct:

- **`index.md` files** are human-readable markdown navigation maps — one per
  directory — listing children with their summaries so an agent can find its way.
  They are *content/curation artifacts*: derived views of the frontmatter
  summaries beneath them (summaries are the source of truth), regenerable by
  `glin index`. When a child is itself a directory, the index references that
  subdirectory's own rolled-up summary rather than listing every descendant, so
  summaries roll up the tree and parent indexes stay small. A soft branching
  guideline (keep a directory under ~15–20 children; else introduce a grouping
  subdirectory) keeps indexes bounded. Per OKF (§6) `index.md` is a reserved, non-concept file and
  carries **no frontmatter** — the sole exception being the bundle-root `index.md`,
  which may hold `okf_version` and nothing else — so `glin index` must not stamp
  `type`/frontmatter into them. The listing format is OKF's bullet form:
  `* [Title](url) - description`.
- **`glin search`** is a live full-text scan of concept bodies and frontmatter
  under `sources/` and `wiki/`. There is no persisted search-index file.

### 4.8 Media & assets

- Diagrams, math, and small tables are **text**, not files: mermaid fenced blocks,
  LaTeX math, and markdown tables. They diff cleanly and travel with their node.
- Real image/figure files live in a **pooled per-KB `assets/` store**, referenced
  by kb-root absolute path (e.g. `/assets/abcd123.png`). Pooling keeps
  references stable when nodes move and gives free deduplication.
- Images downloaded with a source are **adopted eagerly**: when `glin extract finish`
  writes a source, it copies the images that source uses from `raw/` into `assets/`
  and repoints the references. No live node references into `raw/`, so raw stays
  cleanly severable (e.g. for evicting heavy originals).
  Eager is the default; the KB `AGENTS.md` template records it as a per-KB policy in case a KB needs to differ.
- Generated figures (plots, crops) go into `assets/`.

### 4.9 Retrieval

Retrieval is structural: indexes, frontmatter summaries, links, grep,
and `glin search`. This directly follows Karpathy's finding that index files plus
per-doc summaries make vector RAG unnecessary at this scale. Embedding-based search
is a possible future addition (see §10), not a current dependency.

### 4.10 OKF alignment

glin's data model is an intentional **superset of the Open Knowledge Format (OKF)
v0.1** (https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md):
markdown concept documents with YAML frontmatter, a required `type`, kb-root
absolute links, `index.md` progressive-disclosure listings, and optional `log.md`
history. The KB-root `index.md` declares `okf_version: "0.1"`. glin adds structure
OKF leaves open — the `raw/`/`sources/`/`wiki/`/`assets/` tiers, of which `raw/`
and `assets/` are non-concept adjuncts rather than OKF documents — plus the
extension keys noted in §4.4. An OKF consumer can read a glin KB; conformance is
the reason for the field naming adopted above (`description`, `resource`,
`timestamp`, path identity, `# Citations`).

---

## 5. Architecture

### 5.1 Why a guest

glin began as a Pi extension plus a Pi-agnostic CLI.
The extension ran inside an externally installed Pi, so it broke whenever the host Pi diverged from the version glin was built against.
It also tied every user to Pi and to API-key pricing.
Most of glin was already harness-agnostic CLI; the Pi-bound parts were extraction (two tool-less LLM calls plus
deterministic post-processing), a `subagent` tool standing in for Pi's missing native subagents, and a `SYSTEM.md` prompt override.

So glin is now a **guest**: a CLI plus one skill that runs inside the user's harness, on their subscription.
glin builds no agent; the harness supplies the loop, models, compaction, subagents and web search.
Claude Code and Codex are first-class; Pi is best-effort.

### 5.2 Key ideas

- **One umbrella skill, one bundled script.**
  The skill `glin` holds its docs, templates, prompts, and `scripts/glin.mjs`,
  an esbuild bundle of the TypeScript CLI that needs no `node_modules`.
  It installs per KB with `npx skills add`: one real directory at `.agents/skills/glin`,
  symlinked into `.claude/skills/glin`.
  One skill means one script and no name collisions with the user's other skills.
- **Extraction is a two-command protocol around a cheap extractor.**
  `glin extract prepare` stages numbered converted blocks for HTML or text for PDF;
  something cheap selects HTML block ranges and metadata, or writes the PDF body and fields;
  `glin extract finish` does everything mechanical.
  The "something cheap" is the harness's general-purpose subagent following the static `extractor.md`,
  or a headless harness command driven by `glin extract run --cli`.
  Model choice belongs to the calling agent: use the KB's human-owned `AGENTS.md` preference,
  otherwise an obvious cheap fast model at the lowest supported effort; ask if none is obvious
  and suggest recording the choice there. No model is hard-coded by glin.
  This keeps four properties: raw input stays out of the main agent's context;
  post-processing is deterministic code; the extractor is faithful and doesn't wander; it runs on a cheap model.
- **The KB, not the skill install, carries the conventions.**
  `glin init` stamps the `AGENTS.md` managed block and a `CLAUDE.md` import, committed in the KB.
  Extractor instructions ship in the skill; no per-harness agent definitions are stamped.
  The installed skill directories are gitignored; `skills-lock.json` is committed.
  There is no system-prompt override.
- **Staleness is detected mechanically, and `upgrade` fixes it in one step.**
  The managed block records the glin version and a hash of the stamped content.
  Commands warn when the KB is older or the hash differs;
  `glin upgrade` reinstalls the skill and restamps the KB.

### 5.3 The code-vs-judgment boundary

The strict rule: **code does mechanical, deterministic work; the LLM does
judgment work.** Concretely, `glin fetch` archives a page faithfully but does *not*
extract, clean, or interpret its content — content extraction (deciding what the
"main content" is, dropping noise) is an LLM skill. A coding agent's reflex is to
reach for a readability/boilerplate-removal library; that is exactly the
complexity glin deliberately avoids, because that task can't be well-defined in
code and the LLM's instincts are better. Do not add content-extraction heuristics
to glin. The extract protocol follows the same line: `prepare` and `finish` are code; HTML conversion and exact block assembly are mechanical; block selection and metadata are judgment.
PDF body and fields remain judgment.

### 5.4 Tooling vs. data, and ownership

There are two distinct things: **glin the tool** (one codebase, versioned)
and **a knowledge base** (data for one project; there will be many).
The glin repo holds the CLI source and the distributable skill, including the templates stamped into KBs.
A KB is a separate data repo, with its own copy of the skill installed.

Every piece of "how it works" lives in exactly one of three places, decided by two
questions in order:

1. *Does the agent need this in context at all?* If not → it lives in **glin's
   code** (e.g. the `index.md` byte format, how `glin search` scans and ranks,
   fetch internals).
2. If yes, *is it the same across all KBs?* If yes → **tool-owned content**
   (ships with glin, safe to refresh on upgrade). If KB-specific → **the
   human-owned sections of the KB's `AGENTS.md`** (never overwritten).

Tool-owned content has two forms:

- **The managed block** inside each KB's `AGENTS.md` (`<!-- BEGIN GLIN -->` … `<!-- END GLIN -->`,
  the marker pattern beads uses) is always-resident context.
  It carries the structural invariants any agent needs (layout, node types and frontmatter, links and citations,
  `index.md` navigation, immutability), behaviour posture, and the tool manifest.
  It is kept lean because it is always loaded.
- **The skill** holds workflow and procedures (fetching, extracting, discovering, and later curating),
  loaded on demand.

Writing and organizing `wiki/` needs only the managed block.
Anything touching `raw/`, `sources/`, setup or glin's tools loads the skill.

The human-owned part of `AGENTS.md` is a thin layer: topic, purpose and scope,
the emergent organization of that KB's `wiki/`, and key sources.

The operative test is **ownership: who may overwrite what.** `glin upgrade` refreshes the managed block
and the installed skill, and never touches human-owned content.

### 5.5 Commands

`fetch`, `read`, `search`, `index` (alias `reindex`) and `web-search` are plain mechanical commands.
`--help` on each command has the detail; these are the contracts that matter for future changes.

- **`init`** stamps a KB from the skill's templates.
  It never overwrites human content: it appends to an existing `AGENTS.md` or `CLAUDE.md`
  and keeps an existing `index.md`.
  It is safe to rerun after partial failure or on a complete KB:
  it refreshes a valid managed block in place and fills in missing files and skeleton directories.
  Malformed glin blocks still fail.
  Stamped files use a same-directory temporary file plus rename, so a failed write leaves the original intact.
  A stamping failure names the failed path and error, lists paths already created or changed
  (or says nothing changed), and tells the caller to fix access and rerun `glin init`.
- **`upgrade`** first updates the installed skill through `npx skills`.
  If the bundle changed, it re-runs the new bundle so stamping uses the new templates.
  Then it refreshes the managed block and support files atomically.
  Stamping failures report the failed path, error, and paths already changed, as init does;
  recovery is to fix access and rerun `glin upgrade`.
  If the skill can't be updated (no `npx`, offline, not installed with `npx skills`), it warns and still restamps.
  Pi-era KBs are migrated by hand.
- **`extract prepare <archive> <directory>`** validates the paths and the archive, including `meta.json`,
  so a broken archive fails before any model call.
  It stages reduced `input.html` and numbered markdown `blocks.md` for HTML, or unpdf `input.txt` for a PDF,
  in a work directory under `.glin/work/`.
  HTML returns `{workDir, kind, input, selection, archive}`; PDF keeps `{workDir, kind, input, body, fields}`.
  HTML reduction removes non-content markup and attributes and adds line breaks at block boundaries,
  preserving content structure, literal preformatted text, and image paths; article selection remains the LLM's job.
  The raw archive stays untouched.
  A repeat prepare resets that archive's job.
- **`extract finish <workDir>`** reconverts staged `input.html` (never reads `blocks.md`), validates `selection.json`,
  and serializes the selected top-level mdast nodes as a single document, with the required exact article title.
  The node groups correspond exactly to the numbered blocks, including grouped figures.
  The serializer uses default options and its join rules preserve adjacent list boundaries and numbering;
  the separately serialized numbered blocks shown to the model are unchanged.
  Ranges must be non-empty, ascending, in bounds and non-overlapping.
  The selection title must be a non-empty single-line string copied from the article, never the site name.
  If the first kept block is an H1 whose plain text matches that title after whitespace normalization, it is preserved;
  otherwise finish prepends an H1 with the selected title. PDF still reads `body.md` and `fields.json`.
  Finish flags selection gaps: unkept converted blocks with at least 8 words (counted using `markdownText`)
  between the first and last kept block. Short gaps and unkept blocks outside that span are not flagged.
  Gaps never prevent writing: every HTML finish result includes `gaps: [{block, text}]`,
  with block numbers and text previews (an empty array when there are none).
  HTML finish does not use text matching; `extract check` retains the existing read-only text-matching audit.
  It turns the body and metadata into a source node:
  frontmatter from `meta.json` plus fields, eager asset adoption (§4.8), image-reference validation.
  - The destination is always a directory under `sources/`, with a trailing slash optional.
    Explicit `.md` output paths are rejected by prepare and run.
    Finish reuses an existing source there that came from the same archive;
    otherwise it names the file from the body's H1 plain text (without link or emphasis markup),
    replacing unsafe characters with spaces,
    collapsing whitespace, trimming trailing dots/spaces, capping the stem at 200 UTF-8 bytes,
    and refusing hidden or reserved names.
  - Finish never overwrites a source from a different archive, nor one with no `raw` (hand-made or older).
    Same-archive re-extraction overwrites.
    Occupied names gain numeric suffixes (`My Title 2.md`, `My Title 3.md`, …).
    New files are created exclusively, retrying the next suffix on a collision,
    so parallel extractions with the same title can't lose a source.
  - On failure, the work directory is kept for inspection.
- **`extract run <archive> <directory> [--cli '<command>'] [--model provider/id]`** is the harness CLI driver.
  It runs prepare, HTML selection or two PDF calls (body, then fields), and finish.
  HTML uses `prompts/select-html.md` with framed `blocks.md` and returns selection JSON including metadata.
  JSON or selection errors retry once with the same input, then fail.
  When the first valid HTML selection has gaps, the driver makes one second-look call with the selection and gaps.
  A valid reply replaces the selection; a failed or invalid reply leaves the first selection intact,
  with one line on stderr.
  Finish reports the final gaps as `gaps: [{block, text}]`; gaps never prevent writing.
  Custom commands run via the shell from the KB root and receive the system prompt, a blank line,
  then the existing framing/cues and input on stdin; only the reply belongs on stdout.
  `--cli` carries its own model; combining it with `--model` is an error.
  Without `--cli`, it runs tool-less `pi --print` with `--no-session`, `--no-context-files`,
  `--no-skills`, `--no-extensions`, `--system-prompt`, and an empty `--append-system-prompt`.
  `--model` is passed only when supplied; otherwise Pi uses its own default.
  For PDF, it fails straight after the body call when the reply has no H1. Failed jobs stay on disk.

**Output convention.** If a command's product is a **document**, print it raw to stdout (`read`);
if its product is a **record of an action**, print JSON to stdout (`fetch`, `extract`).
Human logs, progress and warnings go to stderr, keeping stdout cleanly machine-parseable for the calling agent.
`search` prints a markdown listing by default (a document); `--json` is the record form.
JSON field names are camelCase, including `raw/**/meta.json`. YAML frontmatter is a separate vocabulary
(OKF: `resource`, `okf_version`, …). Provider request bodies (e.g. Exa) keep the provider's names.

### 5.6 How it's used

- **Setup.** The human runs `git init` and `npx skills add <owner>/glin` in a new directory,
  opens Claude Code or Codex there, and asks for a glin KB. The agent runs `glin init`.
- **Everyday use.** The agent invokes glin as `node .agents/skills/glin/scripts/glin.mjs <cmd>`;
  the managed block and static extractor instructions name that fixed KB-relative path.
- **Extraction through subagents.** The main agent dispatches the harness's general-purpose subagent per archive,
  choosing a cheap model and the lowest supported effort, with a short "Follow .agents/skills/glin/extractor.md"
  message naming archive and output. Several run in parallel and return one line each.
- **Extraction through a CLI.** A harness without subagents uses `glin extract run --cli '<headless command>'`.
  There is no inline extraction fallback: raw input stays out of the main context.
- **Pi.** `SKILL.md` routes to `pi.md` when `PI_CODING_AGENT` is set.
  Pi has no native subagents, so it uses the CLI path; Pi is `extract run`'s default command.
  `pi.md` owns detection, cheap-model selection and missing-key/unknown-model recovery.

The end-to-end loop, mostly agent-driven:

1. **Fetch.** Read an index page (`glin read`), select article links, confirm, fetch each into `raw/` (`glin fetch`).
   Never fetch the index page itself as a source.
2. **Extract.** Turn raw archives into faithful `sources/` nodes.
3. **Curate.** Summarize, write and organize wiki articles, cite sources, maintain indexes and links.
4. **Q&A.** Ask complex questions against the KB; the agent navigates structurally and reads what it needs.
5. **Output.** Render answers as markdown, slides (e.g. Marp), or plots rather than terminal text.
6. **Write-back.** File useful outputs back into the wiki so explorations "add up" and enhance future queries.
7. **Health checks.** Periodic LLM passes for data integrity and new-connection discovery.

### 5.7 Coupling

- glin imports nothing from a harness. The optional default driver is coupled to `pi` CLI flags.
- Claude Code: general-purpose subagent dispatch with a per-call model, and `CLAUDE.md` import syntax.
- Codex: `spawn_agent` dispatch with model and reasoning-effort overrides.
- Custom CLI commands: shell syntax, stdin prompt input and plain reply stdout; flags and model choice belong to the caller.
- `npx skills`: install layout and its `add` / `update` behaviour.
- Within the repo, commands are thin wrappers over `src/lib`, and `src/lib` does not depend on `src/commands`.

### 5.8 Implementation notes

- **TypeScript / Node, one binary with subcommands.** One thing to install and version; one `--help` surface.
  The agent calls glin by shelling out, so every command must be legible from a plain terminal.
  Few dependencies.
- **The bundle is committed.** `npx skills add` installs straight from git, so the built `glin.mjs` lives in the repo.
  `npm run check-bundle` rebuilds, compares against the staged bundle, then smoke-runs it.
  Only the version string from `package.json` is inlined; bundled libraries are devDependencies.
- **Templates and prompts are read from the skill directory at runtime**, not inlined,
  so the stamped content is whatever the installed skill holds.
- **The stamp hash covers only the rendered managed block.**
  It contains nothing KB-specific, so two KBs stamped by the same glin match.
  The check runs once per command, from a hook in `cli.ts` that skips `init` and `upgrade`.
- **Static extractor instructions ship with the skill.**
  `extractor.md` has no substitutions: it runs prepare, reads all staged input (chunked reads allowed),
  writes HTML selection JSON or PDF body and fields using the referenced prompts, runs finish, and returns one line.
  If HTML finish reports a non-empty `gaps`, it prepares the same archive once more, reviews the gaps, and finishes a final selection.
  It uses dedicated file read/write tools when available, otherwise shell file I/O with chunked reads as needed.
  Shell use is limited to glin and file I/O; scripts must not select content or generate prose.
  This fallback is needed for harnesses such as Codex that expose file reads through the shell.
- **The prompts are content rules only.**
  Each consumer (`extract run`, the extractor instructions) supplies its own I/O framing,
  so the rules have one source and the framing can't contradict them.

### 5.9 What glin deliberately does not do

- No agent loop, no model SDK, no API keys for extraction.
- No content-extraction heuristics in code (§5.3).
- No stamping of harness permission settings.
- No hooks or code-level enforcement of `raw/`/`sources/` immutability; that is prompt plus git.
- No mechanical faithfulness check yet.
- No npm publish.

---

## 6. Tradeoffs accepted

- Losing the system-prompt override (the agent keeps its harness's coding framing),
  in exchange for working in any harness that reads `AGENTS.md`.
- Batch extraction costs main-agent context (a few hundred tokens per page),
  in exchange for using the harness's own subagents and subscription.
  Headless-CLI batch drivers are the escape hatch.
- Prompt-only enforcement of `raw/`/`sources/` immutability, backed by git, rather than stamping hooks or settings.
- Very large raw pages may be read in chunks and truncated until extraction input is reduced,
  and nothing mechanical checks faithfulness yet.
- A committed build artifact, in exchange for `npx skills add` working straight from git.
- The agent chooses the extraction model per dispatch or CLI command, with a human-owned KB preference
  rather than a new config file; ambiguous choices require asking the user.
- Two execution paths (general-purpose subagents and headless CLI stdin/stdout),
  in exchange for extracting through whichever harness is in use.
  The caller owns CLI flags and keeping stdout clean.
- A skill copy per KB, in exchange for no collisions with the user's global skills.
- The extractor has unrestricted shell access while it reads untrusted web content.
  Revisit alongside harness permission settings.

---

## 7. Alternatives considered

- **Host: a glin binary embedding Pi via its SDK.** Version control, one install, in-process batch extraction
  with zero main-context cost, exact prompt control.
  Rejected because it makes glin an agent product to maintain, and forces users off the harness and subscription they already use.
- **All extraction through each harness's headless CLI.**
  A custom `--cli` now supports this as an escape hatch without teaching glin each harness's flags.
  General-purpose subagents remain preferred when offered: they use the harness's existing subscription and tools.
  Automatic harness detection and batch scheduling remain deferred.
- **MCP server.** Typed tools in every harness, and MCP sampling would solve the LLM call,
  but neither Claude Code nor Codex supports sampling, and a long-lived server replaces a CLI that already works.
- **Several skills** (fetch, extract, discover). Sharper triggering, but each needs the script
  (duplication or fragile sibling paths) and multiplies collision risk.
- **Rewriting the scripts in Python** (`uv run --script`). Self-contained, but needs python3 and uv,
  and rewrites a tested codebase for no user-visible gain; the esbuild bundle is just as self-contained.
- **A readability library in `fetch`.** Rejected by the code-vs-judgment boundary (§5.3).

---

## 8. Harness facts relied on

These are facts about outside tools, checked on the dates given. Recheck them when a harness changes.

- **`npx skills` (1.9.1, 2026-12-01).** A default install for Claude Code and Codex
  creates one real directory at `.agents/skills/glin` and a symlink at `.claude/skills/glin`.
  `npx skills update glin -p -y` doesn't prompt, but skips skills installed from a local path,
  so `upgrade` reinstalls those with `npx skills add`.
- **Claude Code (2026-12-01).** The built-in general-purpose subagent is available for extraction;
  the Agent tool's per-call `model` accepts a model alias.
  [Subagent model selection](https://code.claude.com/docs/en/sub-agents#choose-a-model).
  Claude Code reads `AGENTS.md` only when no `CLAUDE.md` exists, hence the stamped `CLAUDE.md` import.
- **Codex (2026-12-01).** `spawn_agent` accepts explicit `model` and `reasoning_effort` overrides;
  explicit spawn values override the configured subagent defaults.
  [Subagent model selection](https://learn.chatgpt.com/docs/agent-configuration/subagents#global-settings).
- **Pi (1.7.0, 2026-12-01).** `PI_CODING_AGENT=true` is set for child processes.
  `pi --print` reads piped stdin as the prompt.
  An empty `--append-system-prompt` skips `APPEND_SYSTEM.md` discovery (also in 0.73.1); this is undocumented behaviour.
  Pi still adds a `<cwd>` section to the system prompt.
- **MCP sampling** is supported by neither Claude Code nor Codex (2026-11-30).

---

## 9. Extraction future work

- Reduce HTML noise in extraction input (reduced HTML, not markdown), so large pages fit harness read limits.
- A mechanical faithfulness check in `extract finish`, e.g. output n-gram overlap with the input.
- Pipeline state: which archives are pending or failed.
- Batch scheduling and automatic harness CLI selection, plus `--pending -j N`.
- Documented harness permission settings for unattended runs, and with them a narrower extractor shell.
- Choosing the source `type` beyond `Article`/`Paper`.

---

## 10. Deferred & future directions

Deliberately not built yet, with the seam that anticipates each:

- **Curation skills** — index authoring, health checks ("linting"), finding inconsistencies, imputing gaps,
  proposing new article candidates and connections.
- **Backlinks and move/repair, and a `doctor` broken-link check** — backstops for link integrity (§4.6).
- **Media ingestion (audio / video; linked PDFs)** — direct PDF fetch targets are
  supported (`document.pdf` + `meta.json`; extract via unpdf → `type: Paper`).
  PDFs/audio/video linked from HTML pages are still only reported in `linkedMedia`
  (fetch the PDF URL separately). Audio/video will need their own extraction (ASR
  for audio → a transcript that becomes the retained "raw" for that source, since
  keeping the heavy original is optional).
- **A mechanical link-extraction mode** — intentionally *not* added; first confirm
  whether a stripped `read` of an index is small enough for the agent to read
  directly. Recurring difficulty there is the signal to build it.
- **Embedding / vector search** — only if structural retrieval proves insufficient.
- **A web UI.** Reading and rendering can be fully static; only write-back and curation need something
  running, and that "something" is the user's on-demand agent, not a persistent server.
  A server with a web front-end is optional sugar, deferred until real use shows what it needs.
- **Obsidian (or other) as a viewer** — a strong candidate for browsing the
  rendered KB, consistent with Karpathy's setup; not required by the design.
- **Synthetic data generation / fine-tuning** — Karpathy's far-future idea of
  putting the KB "into the weights"; noted, not pursued.
