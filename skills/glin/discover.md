# Discover sources

Use this when there is a **topic** and no URL.

- Already have an article or PDF URL → `glin fetch` (see [fetch.md](fetch.md)).
- Already have an index / listing / archive page → `glin read`, then fetch (see [fetch.md](fetch.md)).
- Topic, question, author, or publication name only → this skill.

## How to query

Use the harness's built-in web search when available.
Fall back to `glin web-search` when the harness has no web search, or when the user asks for glin/Exa search.

### Exa fallback

`glin web-search` is backed by Exa: a semantic index, not a keyword SERP.
Write the query as a research request — what you want and why — not Google operators.

- Good: `Survey papers on retrieval-augmented generation evaluation benchmarks published since 2023`
- Bad: `RAG evaluation benchmark filetype:pdf`

Narrow with flags, not with “page 2” (there is no cursor):

- `--include-domain` / `--exclude-domain` (repeatable)
- `--start-published-date` / `--end-published-date` (ISO 8601)

If the first results are off-topic, rewrite the query or tighten filters.
Default is 20 results. Raise `--num-results` when that set is useful but incomplete.

Requires `EXA_API_KEY` in the environment.

## Steps

1. **Search.** Use the harness's built-in web search.
   For the Exa fallback, run `glin web-search "<research request>"`, adding domain or date flags when relevant.
2. **Judge.** Pick URLs from titles and snippets. Discard listicles, SEO pages, and off-topic hits.
3. **Confirm** the shortlist when it is more than a couple of URLs, saying that extraction will follow unless opted out.
   Stop for the user unless they said not to; this checkpoint covers both fetching and extraction.
4. **Fetch** each chosen URL with `glin fetch <url>`. Use `--group` when several sources share a domain but not a publication.

## Boundary

Snippets, titles, and highlights are **triage only**. Never copy them into `raw/` or `sources/`.
Fetch the whole chosen set before extracting the successfully fetched archives via [extract.md](extract.md),
including its indexing and one-line results. Report failed fetches without extracting them;
neither fetch nor extraction failures stop the rest of the batch.
This is the default unless the user asks only to fetch, archive or download, or explicitly says not to extract.
