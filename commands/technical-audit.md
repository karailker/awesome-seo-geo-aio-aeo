---
description: Technical audit of the latest crawl run: counts, redirects, canonical, titles, hreflang alternates and headings. Every listed URL cites its crawl row. Read-only.
argument-hint: "<origin>"
---

Run the technical audit for `$ARGUMENTS`. Read-only: no approval needed. Rules: `${CLAUDE_PLUGIN_ROOT}/skills/seo/technical-checks/SKILL.md`.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. Parse `origin`. Stop if it is missing.
2. Use the origin the user gave, or the one in `awesome-seo.json`. The first `awesome-seo` command that takes `--origin` creates the database and the site row, so no migrate or seed step is needed. If no origin is known, stop and ask for it.
3. A crawl run must be stored. If `technical-audit` reports no crawl run, tell the user to run `/crawl-run` first.
4. Call `mcp__plugin_awesome-seo_crawl__crawl_check_transport` with the origin and `output_path` `access/transport-<host>.json` (written under `data/`; never retype the result), and add `--transport` with that file to the command below. If Search Console page files exist under `data/gsc/`, pass them with `--gsc <file>` so the report can list pages the crawl did not check. Run `mkdir -p data/reports` and then `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo technical-audit --origin <origin> [--gsc data/gsc/<file>.jsonl ...] > data/reports/technical-audit-<host>-<date>.md`. Then check the images: `mcp__plugin_awesome-seo_crawl__crawl_check_images` with `pages_path` set to the crawl snapshot file and `output_path` `access/images-<host>.json` (one request per second per host, so 100 images take about two minutes); pass it with `--images`.
5. Show the user the report path and the counts from the Counts section. Quote the report's own wording. Do not add conclusions the report does not state. Say which crawl run the report covers and that it may be partial.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
