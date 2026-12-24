---
description: Write an XML sitemap file from the indexable pages of a crawl run. Local file only; nothing is uploaded or submitted.
argument-hint: "<origin>"
---

Generate a sitemap for `$ARGUMENTS`. Local and read-only on the site.

If `awesome-seo.json` lists several sites, follow "Several sites" in `${CLAUDE_PLUGIN_ROOT}/docs/AGENTS-AND-SKILLS.md`: one site per run, files under its host.

1. Parse `origin`. Stop if it is missing. A crawl run must be stored; if there is none, tell the user to run `/crawl-run` first.
2. Pick the latest full run and say which one. Run `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo sitemap-generate --origin <origin> --run <run id>`.
3. Report the file path, the URL count and the omitted count. Say that only pages that were crawled are in the file, so a capped or partial crawl gives an incomplete sitemap. Do not submit it.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
