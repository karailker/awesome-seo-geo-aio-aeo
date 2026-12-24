---
description: Fetch the site's discovered URLs with the crawl MCP (robots.txt, redirects, extraction) and ingest the run into crawl_runs and crawl_results. Read-only on the site.
argument-hint: "[url-cap, default 500]"
---

Crawl the site's URLs. Read-only. The site gets one request per second per host, identifiable User-Agent, and robots.txt is checked at every redirect hop. A 500-URL run takes about 10 minutes, so say so before starting.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. No migrate step: the first `awesome-seo` command that opens the database creates the crawl tables.
2. Find the site: the origin the user gave, or the one in `awesome-seo.json`. If none is known, stop and ask for it.
3. Input: the latest discovery file from `/sitemap-sync` under `data/snapshots/` (for example `snapshots/sitemap-<timestamp>.jsonl`). If none exists, stop and tell the user to run `/sitemap-sync` first.
4. URL cap: `$ARGUMENTS` if it is a number, otherwise the site's `url_cap` (default 500). If the discovery file has more lines than the cap, run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo sample-urls --origin <origin> --limit <url_cap> --out data/snapshots/sample-<host>.jsonl` and use that file as the input, so every template group is crawled; say it is a sample of N of M URLs.
5. Call `mcp__plugin_awesome-seo_crawl__crawl_fetch_pages` with:
   - `input_path`: the snapshot path relative to `data/`
   - `output_path`: `crawl/<host>-<UTC timestamp>.jsonl` (take it from `date -u +%Y%m%dT%H%M%SZ`; never write one from memory)
   - `url_cap`: from step 4
   - `store_raw_html`: false (default; only change it if the user asks)
6. If the result has `ok: false`, report the errors and stop. Do not ingest.
7. Otherwise run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo crawl-ingest --origin <origin> data/<output_path>`. For a run that is already stored the script adds only what is new, so running it again is safe.
8. Report what the tools returned: run id, URL count, ok, robots-blocked, and error counts, and the error codes (`RATE_LIMITED`, `NOT_REQUESTED`, `ROBOTS_DISALLOWED`, `NOT_FOUND`, `HTTP_ERROR`, `TIMEOUT`, `ROBOTS_UNAVAILABLE`, `NOT_HTML`, `EXTRACT_FAILED`, `TOO_MANY_REDIRECTS`). Do not claim a page's status that the run did not record. A robots-blocked page is "not fetched", not "missing". One call runs at most 30 minutes; if `data.remaining` is above 0, say so. To fetch the rest, call again with the same `input_path`, `output_path` and `url_cap` and `resume: true`, then ingest the file again. After a rate limit, wait before resuming.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
