---
description: GEO, AIO, and AEO audit of the latest crawl run. Measured facts and inferred findings are labeled; every finding cites observations. Read-only.
argument-hint: "[origin] (default: the origin in awesome-seo.json)"
---

Run the GEO/AIO/AEO audit for `$ARGUMENTS`. Read-only. Rules: `${CLAUDE_PLUGIN_ROOT}/docs/ROADMAP.md` P6, `${CLAUDE_PLUGIN_ROOT}/docs/SECURITY-AND-APPROVAL.md`.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. Use the origin the user gave, or the one in `awesome-seo.json`. The first `awesome-seo` command that takes `--origin` creates the database and the site row, so no migrate or seed step is needed. If no origin is known, stop and ask for it.
2. The crawl run must exist: if `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo geo-audit` reports no crawl run, tell the user to run `/crawl-run` first. Do not crawl here.
3. Check AI crawler access on the same sample as the run. Take up to 50 URLs from the latest crawl output under `data/crawl/`. Call `mcp__plugin_awesome-seo_crawl__crawl_check_access` with `site_root` set to the origin and `sample_urls` set to those URLs. Give the call `output_path` `access/<host>-<UTC timestamp>.json` (take it from `date -u +%Y%m%dT%H%M%SZ`; never write one from memory); the file is written under `data/`, so never retype the result. If the call fails, record it as missing data and continue without `--access`.
4. Run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo geo-audit --origin <origin> --access data/access/<file>.json > data/reports/geo-audit-<host>-<date>.md` (drop `--access` if step 3 failed). Then show the user the report path and the summary.
5. Report the measured section first, then the findings. Quote the report's wording. Do not add conclusions the report does not state. Do not present project thresholds as ranking factors.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
