---
description: Search Console and sitemap audit for one period. Every finding cites observations; no evidence, no finding.
argument-hint: "<origin> <start YYYY-MM-DD> <end YYYY-MM-DD>"
---

Run the search-only SEO audit for `$ARGUMENTS`. Read-only: no approval needed. Source of truth for the rules: `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md` and `${CLAUDE_PLUGIN_ROOT}/docs/SECURITY-AND-APPROVAL.md`.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. Parse `origin`, `start`, `end`. Stop if any is missing or a date is not `YYYY-MM-DD`.
2. Use the origin the user gave, or the one in `awesome-seo.json`. The first `awesome-seo` command that takes `--origin` creates the database and the site row, so no migrate or seed step is needed. If no origin is known, stop and ask for it.
3. Pull Search Console data for the period. Use the domain property `sc-domain:<host>` unless the user names another property. Make three calls to `mcp__plugin_awesome-seo_google__google_gsc_search_analytics`:
   - `dimensions: ["page"]`, `output_path: "gsc/<host>-pages-<start>-<end>.jsonl"`
   - `dimensions: ["query"]`, `output_path: "gsc/<host>-queries-<start>-<end>.jsonl"`
   - `dimensions: ["page", "query"]`, `output_path: "gsc/<host>-page-queries-<start>-<end>.jsonl"` (which queries reach which page; used for query intent)
   - All three with `start_date`, `end_date`, `row_limit: 25000`.
   If a call returns `AUTH_MISSING`, `PERMISSION_DENIED`, or `NOT_FOUND`, do not stop. Record the error as missing Search Console data and continue. Never fill in values.
4. If GA4 is connected (`GA4_PROPERTY_ID` given by the user), call `mcp__plugin_awesome-seo_google__google_ga4_run_report` twice for the period: `dimensions: ["sessionSource"]` and `dimensions: ["pagePath"]`, both with `metrics: ["sessions", "totalUsers"]`, and output paths `ga4/<host>-sources-<start>-<end>.jsonl` and `ga4/<host>-pages-<start>-<end>.jsonl`. If the call fails, record it as missing data. Traffic is not included when GA4 is not connected.
5. Make sure sitemap URLs are ingested. If the report later says no sitemap URLs exist, tell the user to run `/sitemap-sync`.
6. Build the report: `mkdir -p data/reports` and then `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo seo-audit --origin <origin> --start <start> --end <end> --gsc data/gsc/<pages file> --gsc data/gsc/<queries file> --gsc data/gsc/<page-queries file> --ga4 data/ga4/<file3> > data/reports/seo-audit-<host>-<start>-<end>.md`. Pass only the files that were written.
7. Show the user the report path and a short summary: the findings with their counts, the first items of the Opportunities section with their numbers (or why nothing was scored), the missing data, and the reconciliation counts. Quote the report's own wording. Do not add conclusions the report does not state. Do not claim sitemap or GA4 results that were not collected.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
