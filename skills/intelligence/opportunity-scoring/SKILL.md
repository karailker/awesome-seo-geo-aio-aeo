---
name: opportunity-scoring
description: Ranks the pages and queries to work on first, from Search Console clicks, impressions and position, by the clicks missing against the site's own usual rate at the same position. Use when a user asks where to start, or to explain the Opportunities section of an SEO audit. Not a traffic forecast.
---

## Purpose
Say which pages and queries deserve attention first and why, using only numbers measured on this site.

## When to use
- After `/seo-audit`, `/site-check` or `/site-audit` with Search Console data for the period.
- Not for: technical problems (use the action plan of the site audit), traffic forecasts, or comparison with other sites.

## Inputs
- `origin` (string), `start` and `end` (YYYY-MM-DD).
- JSONL files from `google_gsc_search_analytics`: one with `dimensions: ["page"]`, one with `dimensions: ["query"]`.

## Tools
1. `google_gsc_search_analytics`, once per dimension, `row_limit: 25000`.
2. `npx -y -p @karailker/awesome-seo-core@0.2 awesome-seo seo-audit --origin <origin> --start <start> --end <end> --gsc <pages file> --gsc <queries file>`: ingests the rows and prints the report with the ranking.

## Method
The report does the scoring; do not recompute it. The rules and constants are in `${CLAUDE_PLUGIN_ROOT}/docs/SCORING.md`, "Opportunities".
- Usual rate: median click rate of the site's own rows at the same rounded position. It needs at least 10 rows.
- Gap: impressions times the usual rate, minus clicks. Listed only when it is larger than chance explains.
- Start with the largest gap. Open the page, or search for the query, and compare title and description with what the searcher wants. The gap does not name the cause, so say what you saw and what you did not check.
- Then read the pages with zero clicks and the queries at positions 8-20 without a gap. They are ordered by impressions, not by a score.

## Evidence rules
- Every listed page and query cites its clicks, impressions and position observation ids. Quote them when you quote an item.
- The finding `gsc-click-gap` is inferred: the numbers are measured, the comparison is project-defined.
- Call the gap "clicks under the site's usual rate". Never call it expected traffic, a gain, or a ranking factor.

## Output schema
The `## Opportunities` section of the SEO audit report, with `### Pages` and `### Queries`. Finding id `gsc-click-gap`.

## Quality checks
- Page rows and query rows count the same clicks: never add the two lists up.
- Both files cover the same property and the same dates as the report.
- Branded queries are left out. Check that `brandTerms` in `awesome-seo.json` names the brand, or a brand query can appear in the list.

## Missing and failed data
- "Not scored" stays "not scored". Give the reason the report states (too few rows at the position, too few impressions, brand query) and no estimate.
- Small sites often have fewer than 10 rows at a position. Suggest a longer period, not a lower limit.
- No Search Console rows: the section says so. Report no opportunities.
