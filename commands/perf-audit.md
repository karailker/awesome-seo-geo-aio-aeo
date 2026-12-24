---
description: Performance audit for a few sitemap URLs: PageSpeed Insights lab and CrUX field values, reported separately. Read-only.
argument-hint: "<url> [url ...] (default: up to 5 sampled sitemap URLs)"
---

Run the performance audit for `$ARGUMENTS`. Read-only. Rules: `${CLAUDE_PLUGIN_ROOT}/docs/SECURITY-AND-APPROVAL.md`, `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. If `$ARGUMENTS` lists URLs, use them. Otherwise take up to 5 URLs from the latest sitemap snapshot under `data/snapshots/` (the most recent `/sitemap-sync` run). Spread the sample across URL paths, not only the homepage. Say which URLs were sampled.
2. For each URL, call `mcp__plugin_awesome-seo_performance__performance_psi_run` with `strategy: "mobile"`. Call it with `strategy: "desktop"` only if the user asks. If PSI fails, the tool runs local Lighthouse and returns `source: "lighthouse-local"` with the PSI error in `warnings`. Say so in the report, and keep those results lab-only.
3. For each URL, call `mcp__plugin_awesome-seo_performance__performance_crux_query` with `url` (or `origin` for the site-level view).
4. CrUX errors: `AUTH_MISSING` means the key variable is not set (`CRUX_API_KEY`). `PERMISSION_DENIED` means the Chrome UX Report API is not enabled for the key's project. `QUOTA_EXCEEDED` means the daily quota is used up. Record the error as missing field data and continue. Do not fill field values from lab values.
5. Report with two separate tables: lab (`lab_*`: Lighthouse run, varies between runs) and field (`field_*`: CrUX p75, real users). Never mix them into one column or one score. Show `field_*` as null when CrUX has no data for the URL. Do not estimate it from lab values.
6. If the user asks for a trend or the field values are poor, call `mcp__plugin_awesome-seo_performance__performance_crux_history` for the origin (or URL) and report the first and last values and the periods. For image LCP, report the subpart series to say where the time goes. For many pages, run steps 2 and 3 over more sample URLs, one at a time, and say how many were sampled.
7. Use the `cwv-diagnosis` skill to name the metric that drives a poor result. List the top opportunities from PSI. Do not present the project's lab performance score as a Google ranking factor.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
