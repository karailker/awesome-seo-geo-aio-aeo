# Gap analysis: AgriciDaniel/claude-seo

Date: 2026-12-05. Source: https://github.com/AgricIDaniel/claude-seo, commit `b209a09` (2026-12-01), MIT license.

Method: read the README, all skill descriptions, selected `SKILL.md` headings, script names and selected docstrings, and
searched our code for the matching checks. Their code was not run, so their behavior and quality are unverified. Their
claims about search engine behavior are unverified too: check official documentation before relying on any (`VERIFY:`).

## Gaps: page-level checks (no new API or dependency needed)

Our extractor reads title, meta description, canonical, lang, hreflang, headings, word count, content hash and
structured data. A search of our code found nothing for the items below.

| Gap | Theirs | Why it matters |
|---|---|---|
| `meta robots` and `X-Robots-Tag` (noindex) | `page_checks.py` | An indexability audit that cannot see `noindex` can miss the largest failure |
| Internal links: inlinks, orphans, click depth, broken internal links | `crawl_site.py`, technical and content skills | We only fetch sitemap and Search Console URLs |
| Images: alt, width/height, lazy loading, format | `seo-images` | No image checks at all |
| Viewport, Open Graph and social tags, title and description length, URL hygiene | `page_checks.py` | Basic on-page hygiene |
| HTTPS redirect, certificate, security headers, www/non-www | `transport_check.py` | Not ranking factors except HTTPS (their own caveat) |
| Raw versus rendered difference (title, canonical, robots, text) | `render_page.py` | We render only text-less pages and do not compare |

## Gaps: analysis and reporting

| Gap | Theirs | Note |
|---|---|---|
| Weighted 0-100 health score and prioritized action plan | `seo-audit` | Our ranked list has no fix text or "how to verify". P12 already plans scoring (project-defined) |
| Field-level drift for one baseline (meta, schema, OG, CWV) | `seo-drift` | Our `diff` covers status, content hash, title, canonical |
| CrUX history, LCP subparts | `crux_history.py`, `lcp_subparts.py` | Same CrUX key; endpoint `VERIFY:` |
| Content quality, E-E-A-T, passage citability, readability | `seo-content`, `seo-geo` | Mostly model judgment; needs separate labeling under our evidence rule |
| Schema generation and deprecated rich-result types | `seo-schema` | We validate recommended properties only |
| Agent readiness (Content-Signal, Markdown delivery, `.well-known`, WebMCP) | `seo-agentic` | Young standards |
| HTML, PDF, Excel reports | `google_report.py` | Needs new dependencies |

## Gaps: whole areas

Backlinks (Moz, Bing, Common Crawl), keyword research, SERP clustering and content briefs, local and maps,
competitor and programmatic pages, SXO, image generation, IndexNow submission, paid extensions (DataForSEO, SE Ranking,
Profound, Firecrawl), other analytics (Matomo, PostHog). Ahrefs and Semrush were already dropped for this project.

## What we have that was not seen there

Yandex Webmaster and Metrica; Bing, Yandex and Google reconciliation against the sitemap; a hash-bound approval gate
for write tools; findings that must cite stored observations; a golden-dataset evaluation.

## Proposed order (superseded by the parity plan)

1. **Indexability and on-page signals.** Success: fixtures with `noindex` (meta and header), missing viewport and missing
   alt produce findings with evidence; golden dataset extended with precision and recall 1.00.
2. **Internal link graph.** Success: orphan, depth and broken-link fixtures reported; the report says when the URL cap
   makes the graph partial.
3. **Transport check.** Success: header, redirect and certificate results from recorded fixtures.
4. **Action plan and scoring (`docs/SCORING.md`).** Success: each item has a fix and a verification step; the score is
   labeled project-defined and is withheld when data is missing.
5. **IndexNow behind the approval gate.** Success: blocked without an approved proposal.

Out of scope unless asked: paid APIs, local and maps, image generation, PDF and Excel export.

Risks: schema migration and larger crawl records for steps 1 and 2; false positives on new checks (compare against the
two real sites before release). Measurement: `corepack pnpm evaluate`, plus a manual check of a sample of findings.
