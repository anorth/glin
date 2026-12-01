# glin as a guest: CLI + skill inside the user's harness

*Detailed design, agreed 2026-11-30.
**This document takes precedence over [design.md](design.md)** wherever they disagree
on architecture, distribution, harness integration, or extraction.
design.md remains the record for the KB data model (§4) and guiding principles (§3).*

## Problem

glin was prototyped as a Pi extension plus a Pi-agnostic CLI.
The extension (`extract` and `subagent` tools) runs inside an externally installed Pi via jiti,
so it breaks when the host Pi diverges from the version glin was built against.
It also ties every user to Pi and to API-key pricing,
when the intended users (the author first, then technically capable friends)
already pay for Claude Code or Codex subscriptions and prefer those harnesses.

Most of glin is already harness-agnostic: `fetch`, `read`, `search`, `reindex`, `web-search`, `init`, `upgrade` are plain Node.
What is Pi-bound is small: the extract tool (two tool-less LLM calls plus deterministic post-processing),
the `subagent` tool (a substitute for Pi's missing native subagents),
`.pi/SYSTEM.md` (a system-prompt override), and `.pi/` stamping in `init`/`upgrade`.

Constraints the design must honour:

- Extraction keeps four properties:
  raw input stays out of the main agent's context;
  post-processing (frontmatter, asset adoption, validation) is deterministic code;
  the extractor is faithful and doesn't wander;
  it runs on a cheap model.
- Extraction must scale to hundreds of pages over time without user intervention,
  **through the harness in use** — glin can't assume `claude` is installed when the user runs Codex.
- Claude Code and Codex must work; Pi is best-effort.
- The code-vs-judgment boundary (design.md §5.2) is unchanged.
- The KB data model (design.md §4) is unchanged.

## Key ideas

- **glin is a guest, not a host.**
  It ships as a CLI plus one skill that runs inside the user's harness, on their subscription.
  We don't build or embed an agent; the harness supplies the loop, models, compaction, subagents and web search.
- **One umbrella skill, one bundled script.**
  The skill `glin` contains its docs, templates, prompts, and `scripts/glin.mjs` —
  an esbuild bundle of the existing TypeScript CLI with no `node_modules`.
  It installs per KB with `npx skills add`.
  One skill means one script copy and no name collisions with the user's other skills.
- **Extraction is a two-command protocol around a cheap extractor.**
  `glin extract prepare` stages the input; something cheap writes `body.md` and `fields.json`;
  `glin extract finish` does everything mechanical.
  The "something cheap" is the harness's native subagent (Claude Code, Codex),
  or a tool-less `pi --print` driven by `glin extract run` under Pi.
  Each harness path is coupled only to that harness's own surface.
- **The KB, not the skill install, carries the conventions.**
  `glin init` (run by the agent) stamps the `AGENTS.md` managed block, a `CLAUDE.md` import,
  and per-harness extractor agent definitions.
  The managed block absorbs what `SYSTEM.md` held; there is no system-prompt override any more.
- **Staleness is detected mechanically.**
  The managed block records the glin version and a content hash of the stamped files;
  glin warns when the KB is older or the hash differs, and the skill tells the agent to run `glin upgrade`.

## Usage (caller's view)

### Setting up a KB (human + agent)

```bash
mkdir my-kb && cd my-kb && git init
npx skills add <owner>/glin            # local install; pick Claude Code and/or Codex
claude                                 # or: codex
> set up a glin knowledge base here about «topic»
```

The agent loads the `glin` skill and runs `node .agents/skills/glin/scripts/glin.mjs init`.
That creates:

```
my-kb/
  AGENTS.md                          human placeholders + glin-managed block (with glin version)
  CLAUDE.md                          contains @AGENTS.md
  index.md
  raw/ sources/ wiki/ assets/
  .claude/agents/glin-extractor.md   model: haiku, restricted tools
  .codex/agents/glin-extractor.toml  cheap Codex model
  .gitignore                         .claude/skills/, .agents/skills/, .glin/work/
```

`skills-lock.json` is committed; the installed skill directories are not.
Extractor agent definitions (`.claude/agents/`, `.codex/agents/`) stay committed in the KB.
Verified with skills 1.9.1, default install (no `--copy`), Claude Code and Codex:
`.agents/skills/glin` is a real directory and `.claude/skills/glin` is a symlink to it.
A fresh clone re-runs `npx skills add`.

### Everyday use (human)

The human talks to their harness as before: "fetch the posts from this index page", "extract everything pending",
"write a wiki page on X citing sources".
In the managed block and both extractor definitions, `glin <cmd>` is shorthand for
`node .agents/skills/glin/scripts/glin.mjs <cmd>`.
The skill file says `node <skill-dir>/scripts/glin.mjs`, the same script when the harness opens the installed skill.
`init` and `upgrade` warn on stderr when the running script's real path is not that file inside the KB.
The Claude Code symlink resolves to the same file, so invoking it does not warn.

### Extraction (main agent, Claude Code / Codex)

For each archive, the main agent dispatches the `glin-extractor` subagent with a two-line task:

```
archive: raw/example.com/blog-my-post
output: sources/example.com/My Post Title.md
```

When the title is not known from archive metadata or the user, pass a destination directory instead:
`output: sources/example.com/` (the trailing slash is required).
If that directory already contains a source whose frontmatter `raw` names this archive, finish reuses it.
Otherwise finish derives a readable filename from the extracted body's H1, so raw input stays out of the main context.

The extractor runs:

```bash
glin extract prepare raw/example.com/blog-my-post "sources/example.com/My Post Title.md"
# → {"workDir": ".glin/work/<id>", "input": ".glin/work/<id>/input.html", "kind": "html",
#    "body": ".glin/work/<id>/body.md", "fields": ".glin/work/<id>/fields.json"}
```

reads `input`, writes `body.md` (faithful markdown, starting with an H1) and `fields.json`:

```json
{ "description": "…", "author": "Jane Doe", "publication": null }
```

then:

```bash
glin extract finish .glin/work/<id>
# → {"output": "sources/example.com/My Post Title.md", "adopted": [...], "deduplicated": [...]}
```

and replies to the main agent with one line using finish's final output path:
`ok sources/example.com/My Post Title.md` or `failed <archive>: <reason>`.
The main agent dispatches several in parallel, then runs `glin index`.

### Extraction (main agent, Pi)

When `PI_CODING_AGENT` is set, the skill tells the agent to run instead:

```bash
glin extract run raw/example.com/blog-my-post "sources/example.com/My Post Title.md" [--model provider/id]
```

`run` does `prepare`, two tool-less `pi --print` calls (body, then fields), and `finish`, in one process.

### Fallback

In a harness with neither native subagents nor a known driver,
the main agent performs the extractor's middle step itself (giving up "raw stays out of main context").

## Shape

### Repo layout (after)

```
glin/
  package.json             bin: { glin: skills/glin/scripts/glin.mjs }; esbuild devDependency
  src/
    cli.ts                 arg parsing + dispatch (bundle entry point)
    commands/              one file per subcommand, incl. extract.ts
    lib/                   reusable logic; gains extract.ts (moved from extension/)
  skills/glin/             the distributable skill (what `npx skills add` installs)
    SKILL.md               routing, invocation, upgrade instruction
    fetch.md               from templates/skills/fetch-articles
    extract.md             rewritten for the protocol above
    discover.md            from templates/skills/discover-sources; built-in search first
    prompts/               extract-html.md, extract-pdf.md, summary.md (moved from extension/)
    templates/             agents-md.md, index.md, extractor wrappers (moved from templates/)
    scripts/glin.mjs       built bundle, committed
  doc/
```

Deleted: `extension/` (extract, subagent, agents runner, README), `templates/system-prompt.md` (merged into the managed block),
`.pi/` stamping and `linkExtension`/`stampSkills` in `src/lib/stamp.ts`,
all `@earendil-works/*` devDependencies, and any third-party dependency made unused by those removals.

### Commands

Unchanged: `fetch`, `read`, `search`, `reindex`/`index`, `web-search`.

Changed:

- `init [dir]` — stamps the files listed under Usage.
  Refuses if `AGENTS.md` already contains a glin block (use `upgrade`).
  If `AGENTS.md` exists without one, appends the block.
  If `CLAUDE.md` exists without `@AGENTS.md`, appends that line; otherwise creates it.
  Appends missing `.gitignore` entries.
- `upgrade [dir]` — updates the installed skill, then regenerates the managed block (version and content hash),
  both extractor agent definitions, the `CLAUDE.md` import line if missing, and `.gitignore` entries.
  A `sourceType: local` install is reinstalled with `npx skills add <source> -y --skill glin`
  for the agents already present, and does not run `npx skills update`.
  Any other install runs `npx skills update glin -p -y` (one skill, project scope, no prompt).
  That add has no project flag; it installs into the KB directory, using the default symlink layout, not `--copy`.
  If the installed bundle's bytes change, upgrade re-execs that bundle with `--skip-skill-update`.
  If npx is missing, offline, or the skill was not installed with npx skills, it warns once and still stamps.
  `--skip-skill-update` skips the installer. Human-owned `AGENTS.md` sections are preserved.
  If `.pi/` exists, it prints one line that Pi-era `.pi/SYSTEM.md` is unused and can be removed.
  Does not migrate Pi-era KBs; that is a manual one-off.

New:

- `extract prepare <archive> <output>` — validates both paths (rules from today's extract tool:
  KB-relative, no `..`, `raw/` and `sources/…​.md` or a directory under `sources/` ending in `/`),
  checks the archive (`meta.json` + `index.html` or `document.pdf`), including a usable source URL and fetched date,
  writes `.glin/work/<id>/job.json` and `input.html` (raw HTML, as today) or `input.txt` (unpdf text),
  and prints the JSON record shown under Usage.
- `extract finish <workDir>` — reads `job.json`, `body.md`, `fields.json`;
  requires a leading H1 (title source) and a non-empty `description`;
  builds frontmatter from `meta.json` + fields (today's `buildSourceFrontmatter` rules);
  adopts assets and rejects invalid image refs (today's `adoptSourceAssets` / `findInvalidSourceImageRefs`);
  writes `output`; removes the work dir on success; prints a JSON record with the final output path.
  For a directory output, reuse a source already in that directory whose frontmatter `raw` names this archive,
  so re-extraction replaces that file even when the H1 wording changes.
  Otherwise derive the filename from the H1: replace `/ \\ : * ? " < > |` and control characters with a space,
  collapse whitespace, trim trailing dots and spaces,
  cap the basename at 200 UTF-8 bytes without splitting Unicode characters, then add `.md`.
  Refuse an empty or unusable basename, a hidden name beginning with `.`, or the reserved names `index` and `log`.
  The same hidden and reserved names are refused when passed as an explicit `.md` path;
  pass an explicit source filename that is not hidden or reserved.
  Refuse to overwrite an existing source unless its frontmatter `raw` identifies the same archive,
  including a hand-made or older source that has no `raw`.
  That ownership check runs before assets are adopted when the destination already exists, so that refusal leaves no new assets.
  Same-archive re-extraction overwrites.
  Exclusive creation prevents parallel title collisions from losing a source.
  On failure: non-zero exit, message on stderr, work dir kept for inspection.
- `extract run <archive> <output> [--model]` — the Pi driver: `prepare`, then
  `pi --print --no-tools --no-session --no-context-files --no-skills --no-extensions --system-prompt <prompt> --model <m>`
  with the input on stdin, once with the extract prompt (→ `body.md`) and once with the summary prompt (→ `fields.json`),
  then `finish`.
  Default model is today's constant (`openai/gpt-5.6-luna`).

### Dependencies

- glin imports nothing from Pi. Pi coupling is the `pi` CLI flags used by `extract run`, nothing else.
- Claude Code coupling: the agent-definition format (`.claude/agents/*.md`), the `haiku` alias, `CLAUDE.md` import syntax.
- Codex coupling: the agent TOML format (`.codex/agents/*.toml`) and a model slug.
- `src/lib` must not depend on `src/commands`; `extract` logic lives in `src/lib/extract.ts` like everything else.

### What glin deliberately does not do

- No agent loop, no model SDK, no API keys for extraction.
- No stamping of harness permission settings (documented instead).
- No hooks or code-level enforcement of `raw/`/`sources/` immutability; that is prompt plus git.
- No faithfulness check yet (future work).
- No npm publish.

## Design detail

### Bundle and paths

- esbuild bundles `src/cli.ts` to `skills/glin/scripts/glin.mjs` (ESM, platform node, all deps inlined).
- Templates and prompts are read from the skill directory at runtime, not inlined.
  Path resolution must work both from the bundle (`skills/glin/scripts/`) and from source under vitest (`src/lib/`);
  replace `PACKAGE_ROOT` in `src/lib/paths.ts` accordingly.
- A freshness check (e.g. `npm run check-bundle`: rebuild, then `git diff --exit-code` on the bundle)
  guards the committed artifact; add it to the repo's pre-commit routine in `AGENTS.md`.
  There is no CI today.

### Managed block and instruction files

- `templates/agents-md.md` (was `templates/agent-prompt.md`) gains the behaviour, tier model, raw traversal, navigation,
  media and tool-manifest content of `SYSTEM.md`, kept lean since it is always resident.
  The tool manifest describes `glin` invocation and drops the `extract`/`subagent` Pi tools.
- The block carries `<!-- glin-version: X.Y.Z <12 hex> -->` inside the markers.
  The hex is a sha256 prefix of the rendered managed block (the hash token replaced by a fixed placeholder)
  and both extractor definition files.
  That input has no KB-specific path, so two knowledge bases stamped by the same glin get the same hash.
- Every command except `init` and `upgrade` calls `checkStamp` once from a commander preAction hook.
  It prints one stderr line when the stamped version is older:
  `glin: this KB was stamped by glin X; run glin upgrade`.
  Otherwise, when the hash is missing or different:
  `glin: this KB's stamped files differ from this glin; run glin upgrade`.
  `SKILL.md` tells the agent to run `glin upgrade` when it sees either line.

### Extractor agent definitions

- Both are generated by `init`/`upgrade` from one source:
  a short protocol wrapper (run prepare, read input, write `body.md` and `fields.json`, run finish, reply in one line)
  plus the three prompts (`extract-html.md`, `extract-pdf.md`, `summary.md`) and the invocation path of the script.
  Pi's `extract run` uses the same prompt files directly, so content rules have one source of truth.
- Claude Code: `name: glin-extractor`, `model: haiku`, tools as narrow as the format allows
  (`Read`, `Write`, and `Bash` restricted to the glin script if the `tools` field supports patterns).
- Codex: `name`, `description`, `model` (the current cheap model slug), `model_reasoning_effort`,
  `developer_instructions`.
  `developer_instructions` is a TOML multiline basic string so the prompt diffs line by line.
  Sandbox and approval policy are inherited from the parent and can't be set per agent.
- The shared prompts are content rules only.
  `extract run`, the extractor wrapper, and the inline flow each supply their own I/O framing.
  The wrapper includes a per-harness file-tools sentence.
  The extractor reads the input in full (chunked reads are allowed) and never summarises or truncates.

### Skill text

- `SKILL.md`: a broad description (glin KB tooling: init, fetch, extract, search, index, upgrade),
  the invocation shorthand, the upgrade instruction, and a routing table to `fetch.md`, `extract.md`, `discover.md`.
- `extract.md`: choose the driver — native `glin-extractor` subagent; `extract run` when `PI_CODING_AGENT` is set;
  otherwise do the middle step inline.
  Dispatch in parallel batches, report one line per archive, run `glin index` after.
- `discover.md`: use the harness's built-in web search; fall back to `glin web-search` (Exa, `EXA_API_KEY`)
  when there is none or the user asks.
- `fetch.md`: unchanged routing rule (`glin read` for index pages, `glin fetch` for sources).
  Note that Codex's default sandbox may block network for `fetch` and `read`, and how to allow it.

## Done checks

- **Self-contained bundle.** `npm run build`, copy `skills/glin/` to an empty temp dir outside the repo,
  run `node <tmp>/scripts/glin.mjs --help` and `fetch` against a real URL inside a scratch KB.
  Evidence: both succeed with no `node_modules` present.
- **Install.** In an empty dir, `npx skills add <path-or-repo>` for Claude Code and Codex (default, no `--copy`).
  Evidence: `.agents/skills/glin` is a real directory, `.claude/skills/glin` is a symlink to it, and the script runs.
- **init.** In the empty dir, run `init`. Evidence: the file tree under Usage, managed block with version,
  `CLAUDE.md` containing `@AGENTS.md`, both agent definitions referencing the correct script path.
  Running `init` again refuses.
- **upgrade.** Edit a human-owned `AGENTS.md` section and add a custom line to `CLAUDE.md`, bump the version, run `upgrade`.
  Evidence: human content preserved, block and agent definitions refreshed, stale-version warning gone.
- **Stale warning.** With an older version in the block, any KB command prints the one-line warning on stderr only;
  stdout is unchanged.
- **prepare/finish.** On an HTML fixture archive and a PDF fixture archive, with hand-written `body.md`/`fields.json`:
  the source node's frontmatter matches what today's extension produces for the same inputs; images are adopted;
  a body without an H1 fails with a non-zero exit and the work dir kept.
- **Claude Code end-to-end** *(needs a human with a subscription)*. Fetch an article, ask to extract it.
  Evidence: the transcript shows `glin-extractor` running on Haiku, the source written, a one-line result in the main context.
- **Codex end-to-end** *(needs a human)*. Same, with the cheap model.
- **Pi end-to-end** *(needs a human)*. Same via `extract run`.
- **Removal.** No `@earendil-works` imports or dependencies; `extension/` and `templates/system-prompt.md` gone;
  `npm test`, `npm run lint`, `npm run typecheck` pass.

## Tradeoffs accepted

- We accept losing the system-prompt override (the agent keeps its harness's coding framing)
  in exchange for working in any harness that reads `AGENTS.md`.
- We accept that batch extraction costs main-agent context (a few hundred tokens per page)
  in exchange for using the harness's own subagents and subscription; the `extract run` drivers are the escape hatch.
- We accept prompt-only enforcement of `raw/`/`sources/` immutability, backed by git, in exchange for not stamping hooks or settings.
- We accept that very large raw pages may be read in chunks and truncated until HTML reduction lands,
  and that nothing mechanical checks faithfulness until the faithfulness check lands.
- We accept committing a build artifact in exchange for `npx skills add` working straight from git.
- We accept that the extractor model for Claude Code / Codex is fixed in stamped files that `upgrade` overwrites,
  in exchange for not introducing configuration yet.
- We accept three driver surfaces (Claude agent format, Codex agent format, `pi` CLI flags),
  each a small and relatively stable coupling, in exchange for running extraction through whichever harness is in use.
- We accept per-KB copies of the skill in exchange for no collisions with the user's global skills.
  The default install is one real directory plus a symlink, not two independent copies.
- We accept that the extractor's Bash tool is unrestricted while it reads untrusted web content.
  Revisit under glin-fwu.

## Alternatives considered

- **Host: glin binary embedding Pi via its SDK** (glin-33e). Version control, one install, batch extraction in-process
  with zero main-context cost, exact prompt control.
  Lost because it makes glin an agent product to maintain, and forces users off the harness and subscription they already use.
  Superseded by this design.
- **All extraction through each harness's headless CLI** (`claude -p`, `codex exec`, `pi --print`) via `extract run`.
  Tool-less everywhere and no main-context cost, but couples glin to three CLIs' flags and auth,
  and nested `codex exec` inside Codex's sandbox is unverified. Kept as future work for batch use.
- **MCP server.** Typed tools in every harness, and MCP sampling would solve the LLM call,
  but neither Claude Code nor Codex supports sampling, and a long-lived server replaces a CLI that already works.
- **Several skills** (fetch, extract, discover). Sharper triggering, but each needs the script (duplication or fragile sibling paths)
  and multiplies collision risk.
- **Rewrite the scripts in Python** (`uv run --script`). Self-contained scripts, but requires python3 and uv,
  and rewrites ~3,000 tested lines for no user-visible gain; an esbuild bundle gives the same self-containment.

## Open questions and risks (left to the builder to verify)

- Does `npx skills` discover a skill at `skills/glin/SKILL.md` in this repo, and does it copy the whole directory
  (including `scripts/`, `prompts/`, `templates/`)? If not, adjust the layout.
  Verified for glin-c99.1 with skills 1.9.1 and `--copy`:
  discovers one `glin` skill and copies `scripts/` and `templates/`
  into both `.claude/skills/glin/` and `.agents/skills/glin/`.
  Verified for glin-mw4 with skills 1.9.1, default install (no `--copy`), Claude Code and Codex:
  `.agents/skills/glin` is the real directory and `.claude/skills/glin` is a symlink to it.
  `npx skills update glin -p -y` does not prompt.
  It skips `sourceType: local` and prints that no installed skill matched.
- Does the Claude Code agent `tools` field accept a pattern restricting `Bash` to the glin script? If not, use plain `Bash`.
  Verified for glin-c99.4 on 2026-11-30: the [subagent docs](https://code.claude.com/docs/en/sub-agents#restrict-which-tools-a-subagent-can-use)
  describe tool selection, with command restrictions handled by permissions or hooks.
  The [tools reference](https://code.claude.com/docs/en/tools-reference#configure-tools-with-permission-rules-and-hooks)
  lists the fields accepting command patterns; subagent `tools` is not among them.
  Stamp `Read, Write, Bash`; the wrapper instructs Bash use only for the glin script, without stamping permissions.
- Codex model and agent format verified for glin-c99.5 on 2026-11-30:
  the [model catalog](https://learn.chatgpt.com/docs/models) identifies `gpt-6-luna` for efficient extraction work,
  and the [custom-agent docs](https://learn.chatgpt.com/docs/agent-configuration/subagents#custom-agents)
  confirm standalone `.codex/agents/*.toml` files with `name`, `description`, `model`, and `developer_instructions`.
  Agents inherit parent permissions; their files cannot override sandbox or approval settings.
  Stamp `model_reasoning_effort = "high"` as recommended for Luna by the subagent docs,
  so an unsupported parent effort such as `ultra` is not inherited.
  The [network documentation](https://learn.chatgpt.com/docs/agent-approvals-security#network-access)
  confirms network is off by default in `workspace-write`; users can approve requests or set
  `[sandbox_workspace_write] network_access = true` in their own configuration.
- Bundle size: unpdf pulls in pdf.js. If the bundle is several MB, consider whether that matters for install or KB clones (it is gitignored in KBs).
- Default install keeps one skill directory and a Claude Code symlink, so those two paths cannot drift.
  A `--copy` install can. The content hash warns when the running script's stamped files differ from the KB.

## Future work

- HTML reduction for extraction input (glin-xsy), reduced HTML not markdown — first follow-up.
- Faithfulness check in `extract finish` (e.g. output n-gram overlap with input), with `--force`.
- Pipeline state: pending/failed tracking (glin-dmr).
- Batch drivers: `extract run` for `claude -p` and `codex exec`, plus `--pending -j N`.
- Documented harness permission settings for unattended runs.
