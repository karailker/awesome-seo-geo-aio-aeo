---
description: Audit one page: on-page signals, structured data, indexability and PageSpeed. Read-only.
argument-hint: "<url>"
---

Audit the single page `$ARGUMENTS`. Read-only. Stop and ask if no URL is given.

1. Call `mcp__plugin_awesome-seo_crawl__crawl_extract_structured_data` with the URL. If the page has no text, call it again with `render: true` and report both.
2. Call `mcp__plugin_awesome-seo_performance__performance_psi_run` (`strategy: "mobile"`) and `mcp__plugin_awesome-seo_performance__performance_crux_query` with the URL. Keep `lab_*` and `field_*` separate; null field values stay null.
3. Report what the tools returned: status and redirects; noindex (meta robots and X-Robots-Tag); canonical; title and description with their lengths (use `signals.title_length` and `signals.description_length` from the tool; never count characters yourself, and if a value is null say so); headings; viewport; Open Graph; images without alt or dimensions; structured data types and syntax errors; the performance values.
4. For each problem give the fix and how to verify it. Label anything that is your judgment, not a measurement, as "judgment". Do not give a score for one page. Checks that need the whole site (duplicates, orphans, hreflang return links) are not done here: say so.

Language: write the report in English. If the user asks for another language, write the prose in that language and keep field names, ids, file names and quoted tool output unchanged.
