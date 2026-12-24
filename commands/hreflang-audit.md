---
description: Hreflang audit of the latest crawl run: language-region codes, self reference, return links, failing alternates, x-default and canonical conflicts. Read-only.
argument-hint: "[origin] (default: the origin in awesome-seo.json)"
---

Run the hreflang audit for `$ARGUMENTS`. Read-only.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. Use the origin the user gave, or the one in `awesome-seo.json`. If no origin is known, stop and ask for it.
2. A crawl run must be stored. If `technical-audit` reports no crawl run, tell the user to run `/crawl-run` first.
3. Run `mkdir -p data/reports` and then `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo technical-audit --origin <origin> > data/reports/hreflang-audit-<host>-<date>.md`.
4. Show the `## Hreflang` section and every line under `## Missing data` that affects it. Quote the report's own wording and keep the row ids. Say which crawl run the report covers.
5. If the section says no page lists alternates, say that there is nothing to judge. Do not call the site correct.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
