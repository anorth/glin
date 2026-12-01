# Extract sources from raw archives

Use after material has been fetched into `raw/` and the user asks for citeable `sources/` nodes.
Extraction is separate from fetching; continue past fetch only when asked.
HTML archives yield `type: Article`; PDF archives yield `type: Paper`.

Run commands from the KB root.
Here, `glin` means `node <skill-dir>/scripts/glin.mjs` as described in [SKILL.md](SKILL.md).

## Choose the extraction flow

Choose the output path using the article title and the KB's organization conventions.
Use a title-based filename with minimal punctuation, rather than a URL slug.
Use a full output path when the title is known from `meta.json`'s `title`, or supplied by the user.
Otherwise pass the destination directory with a trailing slash, such as `sources/example.com/`.
If that directory already has a source whose frontmatter `raw` names this archive, finish reuses it even when the H1 changed.
Otherwise finish derives the filename from the extracted H1 title.
Do not read raw input in the main context to choose a filename.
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
output: sources/example.com/My Post.md
```

Dispatch up to four distinct archives in parallel, wait for their one-line results, then dispatch the next batch.
Do not prepare the same archive concurrently.
Ensure different archives have distinct explicit output filenames before dispatch; directory outputs may be shared.
The subagent needs workspace reads and writes and shell access to the glin script, but no network access.
It handles prepare, all raw reads, body and metadata writing, and finish in its own context.

## Harness CLI

If the harness has no subagents, use its non-interactive command with its cheapest model, following the model rule above:

```sh
glin extract run raw/example.com/my-post "sources/example.com/My Post.md" --cli '<headless harness command with its model>'
```

Run once per archive, waiting for it to finish before the next.
The command runs from the KB root and receives the system prompt, a blank line, then the framed input and response cues on stdin.
It must return only the markdown body on the first call and only fields JSON on the second call, on stdout.
Choose flags that suppress interactive prompts and keep logs off stdout; `--cli` carries its own model.
Do not combine `--cli` with `--model`.
The driver runs prepare and finish and prints finish's JSON (`output`, `adopted`, `deduplicated`).
On failure, it prints the error on stderr and keeps the work directory for inspection.
Do not extract inline in the main agent.

## Results

Collect `ok <output>` or `failed <archive>: <reason>`, using the final `output` path printed by finish.
Do not read raw input or resulting sources in the main agent.
Finish refuses collisions with sources belonging to another archive, including when titles resolve to the same filename.
On a title collision, retry that archive with an explicit output path (prepare again).
Re-extraction of the same archive overwrites the source; do not ask for confirmation.
Do not hand-edit sources; re-extract to change them.
Report the one-line results, including failures, and run `glin index` after all archives.
Scope is extraction into `sources/`, unless the user also asked for wiki work.
