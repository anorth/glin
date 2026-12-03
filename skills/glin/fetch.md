# Fetch articles

## Fetching a single article

Use this when the user points you at a **single** article or PDF URL and wants it fetched, grabbed, added or saved.

- Use `glin fetch <url>` to fetch the article or PDF.

This will persist the material to disk in `raw/` (HTML archives as `index.html`,
PDF archives as `document.pdf`). After a successful fetch, follow [extract.md](extract.md)
to create a source and regenerate indexes, unless the user asks only to fetch, archive or download,
or explicitly says not to extract. Report a failed fetch; do not extract it.
Surface any `linkedMedia` as described in step 5 below.

## Fetching multiple articles from an index or directory page

Use this when the user points you at an index / listing / archive page and wants
many of the articles it links to be fetched.

### Routing: read vs fetch (the key rule)

- Use **`glin read <url>`** for the index page and any page you only need to look
  at — reference pages, checking where a link goes. `read` persists nothing,
  strips `<script>` and `<style>`, and returns absolute links, so it's the right
  tool for inspecting a listing.
- Use **`glin fetch <url>`** only for the articles you are adding to the knowledge base.
  `fetch` writes to `raw/`.
- **Never `glin fetch` the index page.** It is not a source; fetching it leaves an
  unwanted archive in `raw/` and hands more data than you need. Read it instead.

### Steps

1. **Read the index.** `glin read <index-url>`. The result is already stripped and
   has absolute links — read it directly and pull the article links from it. You
   should not need to write parsing scripts; if the listing is unusually large,
   read it in parts rather than building extraction tooling.
2. **Select the article links.** Identify the links that point to individual
   articles or posts (usually individual pages on the same domain). Ignore
   navigation, pagination, category/tag pages, and social or external links. Apply
   any constraints the user gave — specific items to skip, sections to include or
   exclude. If the listing is organised under headings or
   sections, use them to honour section-based constraints.
3. **Confirm before fetching.** Present the selected list (grouped by section if
   the index is, with URLs), saying that extraction will follow unless the user opted out.
   Stop for the user to confirm or adjust. Do not fetch the whole set until they have okayed the list —
   this checkpoint covers both fetching and extraction.
4. **Fetch each confirmed article.** Run `glin fetch <url>` per article. Use
   `--group <name>` when the index represents a distinct publication or author
   sharing a domain with others, so the archives nest sensibly; skip it when the
   domain is itself the publication.
5. **Extract and report back.** Fetch the whole confirmed set before starting extraction.
   Follow [extract.md](extract.md) for the successfully fetched archives, unless the user opted out.
   Report failed fetches without extracting them; neither fetch nor extraction failures stop the rest of the batch.
   Report extraction results in extract.md's one-line format and regenerate indexes as it directs.
   Summarise what was fetched, and surface anything notable in
   each fetch's `linkedMedia` — PDFs, audio, or video the post links but that
   `fetch` did not download — so the user can see what is being left behind.
   If the user wants a linked PDF archived, run `glin fetch` on that PDF URL
   separately (direct PDF URLs are valid fetch targets).

## User instruction precedence

The user gives instructions that specifically contravene some guidance here, follow the user's instructions.
For example, if the user requests that you do not confirm before fetching, then go ahead and fetch after selecting the article links.

## Scope

By default, fetch into `raw/`, then hand over to [extract.md](extract.md) for `sources/` and indexing.
Stop after fetching when the user asks only to fetch, archive or download, or explicitly says not to extract.
