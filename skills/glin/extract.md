# Extract sources from raw archives

Use after material has been fetched into `raw/`, unless the user opted out of extraction.
Also use this procedure when the user asks to extract existing archives.
HTML archives yield `type: Article`; PDF archives yield `type: Paper`.

Run commands from the KB root.
Invocation is described in [SKILL.md](SKILL.md#invocation).

## Choose the extraction flow

Use targeted globs and patterns when locating archives; there may be many archives and files per archive.
Choose a destination directory under `sources/` using the KB's organization conventions, such as `sources/example.com`.
Group by publication, domain or author, nesting only as the material needs.
A trailing slash is optional; `.md` output paths are rejected.
Finish reuses a source there whose frontmatter `raw` names this archive, even when the H1 changed.
Otherwise finish derives the filename from the extracted H1 title and adds a numeric suffix if the name is occupied.
Both paths must be KB-relative, with no `..` segments.

## Model choice

If the KB's `AGENTS.md` names an extraction model, use it.
Otherwise choose the obvious cheapest fast model the harness offers and the lowest reasoning effort it allows.
If no cheap model is obvious, ask the user which to use.
Suggest recording the choice in the human-owned part of the KB's `AGENTS.md`, for example an "Extraction model" line.

## General-purpose subagent

When the harness offers subagents, dispatch its general-purpose subagent for each archive.
Set the model and reasoning effort on the dispatch according to the rule above.
Send a short message pointing at the static instructions, substituting the actual paths:

```text
Follow .agents/skills/glin/extractor.md.
archive: raw/example.com/my-post
output: sources/example.com
```

Dispatch up to four distinct archives in parallel, wait for their one-line results, then dispatch the next batch.
Do not prepare the same archive concurrently.
Different archives may share a destination directory.
The subagent needs workspace reads and writes and shell access to the glin script, but no network access.
It handles prepare, all staged reads, selection or body and metadata writing, and finish in its own context.

## Harness CLI

If the harness has no subagents, use its non-interactive command with its cheapest model, following the model rule above:

```sh
glin extract run raw/example.com/my-post sources/example.com --cli '<headless harness command with its model>'
```

Run once per archive, waiting for it to finish before the next.
The command runs from the KB root and receives the system prompt, a blank line, then the framed input and response cues on stdin.
For HTML, it returns only selection JSON (ranges, required exact article title and metadata) per call.
The title is copied, never rewritten or replaced by the site name. Keep the article H1 block when present.
Finish preserves a leading H1 whose plain text matches the title after whitespace normalization,
otherwise it prepends an H1 with that title.
For PDF, it returns only the markdown body on the first call and fields JSON on the second, on stdout.
Choose flags that suppress interactive prompts and keep logs off stdout; `--cli` carries its own model.
Do not combine `--cli` with `--model`.
The driver runs prepare and finish and prints finish's JSON (`output`, `adopted`, `deduplicated`, plus `gaps` for HTML).
On failure, it prints the error on stderr and keeps the work directory for inspection.
Invalid HTML JSON or selections retry once with the same input, then fail.
HTML finish and run always write the source and report `gaps: [{block, text}]` (an empty array when there are none).
These are unkept converted blocks with at least 8 words between the first and last kept block;
short gaps and unkept blocks outside the selected span are not flagged.
Gaps never prevent writing. When the first valid selection has gaps, run asks the command for one second look;
a valid reply replaces the selection, and a failed call or invalid reply keeps the first one, noted on stderr.
Do not extract inline in the main agent.

## Results

Collect `ok <output>` or `failed <archive>: <reason>`, using the final `output` path printed by finish.
Do not read raw input or resulting sources in the main agent.
Finish preserves sources from other archives, adding numeric suffixes such as `My Post 2.md` for occupied names.
Re-extraction of the same archive overwrites the source; do not ask for confirmation.
Do not hand-edit sources; re-extract to change them.
Report the one-line results, including failures, and run `glin index` after all archives.
Scope is extraction into `sources/`, unless the user also asked for wiki work.

## Audit existing sources

Run `glin extract check sources/example.com/*.md` to check existing sources against their archived HTML.
It writes nothing and prints a JSON array with each source's missing-block snippets, or a skip reason
for PDF archives, absent `raw` fields, and missing archives.
Flagged blocks still exit 0; invalid paths and unreadable files exit nonzero.
The check detects omissions inside the matched article span, not content cut from the start or end.
