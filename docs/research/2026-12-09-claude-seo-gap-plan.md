# Plan: bring awesome-seo to claude-seo's level (2026-12-09)

Evidence: the full test of both plugins (`2026-12-08-full-test-matrix.md`), claude-seo run on a real site (site-b.example, sandboxed, no credentials; site-b `docs/claude-seo-denetimi-2026-12-09.md`), and the site-a.example work.

## What the claude-seo run showed

| Observation | Meaning for us |
|---|---|
| One audit produced 12 findings files, a validated `audit-data.json`, a fix kit (JSON-LD, robots, title/description CSV) and a 90-day plan in about 11 minutes of work | Our `audit` gives a ranked list and a report, no paste-ready fixes and no plan |
| It judged template quality of 3,349 dictionary pages, search-intent fit (SXO), entity grounding and missing `BlogPosting` | We measure none of these |
| It misread a deliberate prerender script as a defect, tuned text heuristics to English, and counted a tracking pixel as an image | Parity must not copy false positives; every check needs a test on real pages |
| Its crawl was capped at 200 pages and said so | Our coverage statements are already as honest; keep them |
| It had no field data without keys | Our CrUX, PSI, Search Console and Merchant cross-checks are where we are ahead |

## Gaps, ordered

Hard rules apply to every item: evidence for each finding, missing data reported as missing, no scores presented as ranking factors, `VERIFY:` for limits, no network in tests, write tools behind approval.

| Phase | Capability (claude-seo skill) | Measurable, no paid service | Done when |
|---|---|---|---|
| G1 | Templated and programmatic page quality (`programmatic`) | Group URLs by path template, sample per group, measure unique-text share, word count, title/description uniqueness, internal links, sitemap share | One report section per template group with evidence ids; test on a fixture with two templates |
| G2 | Content and intent (`content`, `sxo`) | Page-type vs query-type from Search Console queries (own data), readability for Turkish and English, thin content using main-content words | Labeled "measured" vs "model judgment"; Turkish fixture passes |
| G3 | Fix kit (`audit` outputs) | Write paste-ready files from measured facts only: JSON-LD for pages that lack it, robots/sitemap, title and description CSV | Files validate; nothing is invented (no unverified prices or ratings) |
| G4 | Audit envelope (`audit-data.json`) and validator | A schema for the report data with a validator | `awesome-seo audit --json` validates against the schema |
| G5 | Plan (`plan`) | A dated plan generated from the ranked findings, owner and verification per item | Plan items trace to finding ids |
| G6 | Entity and brand grounding (`geo`) | Brand name search through the allowed search tool, consistency of name and counts across site and store listings | Labeled inferred; recheck date stored |
| G7 | Agent readiness (`agentic`) | llms.txt and robots rules (have), accessibility-tree checks, structured-data coverage | Already partly done; add the missing checks |
| G8 | Reports (HTML, PDF, XLSX) | Render the Markdown report to HTML first (no new dependency); PDF and XLSX need a dependency decision | Approval before adding dependencies |
| G9 | Images (`images`) | File size, format, dimensions, alt quality; exclude `<noscript>` images | Test on a fixture with a tracking pixel |
| G10 | Backlinks free tier, keyword discovery, clustering | Common Crawl domain metrics, keywords from the site's own crawl and Search Console | Limits marked `VERIFY:` |
| G11 | Subagent parallelism | Split `audit` work so independent sections run in parallel | Same output, shorter run |

Out of scope unless asked: paid services (DataForSEO, Ahrefs, SE Ranking, Profound, Moz), image generation, local and maps, Matomo and PostHog, competitor pages.

## Where we must stay better

- Cross-check against the site's own data (Search Console, GA4, Bing, Merchant, CrUX), approval-gated writes, destination-aware Merchant status (still a gap: the report does not say which destination rejected a product), reproducible evidence ids.
- No false positives from page chrome: keep `<noscript>`, main-content and template-aware checks.

## Next step

G1, G9 (already half done), G3 and G4 first: they are measurable with what we collect and close the most visible gap. Each phase ends with tests, a live check on site-a.example and site-b.example, and the status line in `docs/ROADMAP.md`.

## Status

- G1: implemented as the "Template groups" section of the technical audit (`packages/core/src/report/template-groups.ts`, thresholds in `docs/SCORING.md`); live checks on site-a.example and site-b.example copies pending review.
