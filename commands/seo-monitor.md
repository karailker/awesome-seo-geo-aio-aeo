---
description: Check the site for what got worse since the last check (new noindex, status and canonical changes, URLs dropped from the sitemap, lost impressions, CrUX field regressions) and write an alert file. Read-only.
argument-hint: "[origin] (default: origin from awesome-seo.json)"
---

Monitor `$ARGUMENTS`. Read-only: no write tool is called and no approval is needed. The first run records a baseline; later runs compare with the previous one. Details: `${CLAUDE_PLUGIN_ROOT}/docs/MONITORING.md`.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

Take `<timestamp>` for every file name from `date -u +%Y%m%dT%H%M%SZ`; never write one from memory. A failed step is missing data: leave its option out of step 5, and never fill in values or reuse an older file in its place.

1. Sitemap. Call `mcp__plugin_awesome-seo_crawl__crawl_discover_sitemap` with the origin, `url_cap: 50000` and `output_path` `snapshots/sitemap-<timestamp>.jsonl`. If it succeeds, `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo sitemap-ingest --origin <origin> data/<output_path>`.
2. Crawl. If the list is longer than the site's `url_cap` (default 500), run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo sample-urls --origin <origin> --limit <url_cap> --out data/snapshots/sample-<host>.jsonl` and use that file; otherwise the discovery file. Call `mcp__plugin_awesome-seo_crawl__crawl_fetch_pages` with `output_path` `crawl/<host>-<timestamp>.jsonl`, then `crawl-ingest`. While `data.remaining` is above 0 because of the time limit, call again with `resume: true` and ingest again. Do not resume after a rate limit.
3. Search Console, when connected: `mcp__plugin_awesome-seo_google__google_gsc_search_analytics` for the 28 days ending 3 days ago, `dimensions: ["page"]`, `row_limit: 25000`, `output_path` `gsc/<host>-monitor-<timestamp>.jsonl`.
4. CrUX, when connected: `mcp__plugin_awesome-seo_performance__performance_crux_query` with `form_factor: "PHONE"` for the origin and for each URL in `performance.urls`, each with its own `output_path` `performance/crux-<name>-<timestamp>.json`.
5. `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo monitor --origin <origin> --run <run id> --sitemap data/snapshots/sitemap-<timestamp>.jsonl --gsc data/gsc/<file> --crux data/performance/<file> [--crux ...]`, leaving out the options of failed or unconnected sources.
6. Show the command's output as it is, including "Not checked" and the alert file path. Do not add causes or advice the output does not state.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
