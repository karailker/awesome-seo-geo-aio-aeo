---
description: Discover the site's sitemap URLs with the crawl MCP and ingest them into the pages table (idempotent).
argument-hint: "[sitemap-url]"
---

Sync sitemap URLs for the site. Read-only: no approval needed.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. Use the origin the user gave, or the one in `awesome-seo.json`. The first `awesome-seo` command that takes `--origin` creates the database and the site row, so no migrate or seed step is needed. If no origin is known, stop and ask for it.
2. Find the sitemap with `mcp__plugin_awesome-seo_crawl__crawl_discover_sitemap` called with the origin. The server reads the robots.txt `Sitemap:` lines first, then `/sitemap.xml`, and lists the candidates it tried.
3. If `$ARGUMENTS` gives a sitemap URL, use it. Otherwise use the site's sitemap URL from step 2.
4. Call the MCP tool `mcp__plugin_awesome-seo_crawl__crawl_discover_sitemap` with:
   - `sitemap_url`: the sitemap URL
   - `output_path`: `snapshots/sitemap-<UTC timestamp, e.g. 20261105T100000Z>.jsonl` (take it from `date -u +%Y%m%dT%H%M%SZ`; never write one from memory)
   - `url_cap`: 50000 (the whole list; the site's `url_cap` limits how many pages are fetched, not listed)
5. If the result has `ok: false`, report the errors and stop. Do not ingest.
6. Otherwise run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo sitemap-ingest --origin <origin> data/<output_path>`. The JSONL path is under the data directory (`data/`).
7. Report what the tool and the ingest actually returned: URL count, sitemap count, skipped lines, every error and warning code. Do not infer values for sitemaps that failed. If a child sitemap failed, say which one.

Running it again with the same sitemap is safe: pages are keyed by site and URL, so only `lastmod` and `last_seen_at` change.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
