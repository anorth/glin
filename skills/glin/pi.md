# Pi

Check once per session with `printenv PI_CODING_AGENT`; when set, the harness is Pi.
Pi has no native subagents.
Where a procedure dispatches a subagent, use the harness CLI path instead.
For extraction, follow [extract.md](extract.md) using `glin extract run`; Pi is the default when `--cli` is omitted.

If the KB's `AGENTS.md` names an extraction model, use it with `--model provider/id`.
Otherwise choose an obvious cheap fast model, for example by inspecting `pi --list-models`.
If none is obvious, ask the user which provider/id to use.
Suggest recording the choice in the human-owned part of the KB's `AGENTS.md`, for example an "Extraction model" line.

```sh
glin extract run raw/example.com/my-post sources/example.com --model provider/id
```

Without `--model`, Pi uses its own default.
The driver runs a tool-less `pi --print` selection call for HTML, with a second look if it leaves gaps, or two calls (body and fields) for PDF, then finish; it does not read the raw input into the main agent.
Report `ok <output>` from finish's JSON, or `failed <archive>: <reason>`, then run `glin index` after all archives.
On a missing-key or unknown-model error, stop and ask the user which provider/id to use.
